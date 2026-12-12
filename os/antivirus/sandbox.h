/* Doodle Antivirus — the cage the scanning engines live in.
 *
 * The engines open files that may have been made to attack whoever opens them, so after they start they lock
 * themselves down (best effort: an older kernel without Landlock still gets the seccomp half):
 *   Landlock  may read any file the person can, may write only in its own scratch folder, no TCP at all
 *   seccomp   can't start programs, open sockets, trace or attach to other processes, load kernel code,
 *             mount things or change namespaces (each of those just fails with EPERM)
 *   no core dumps, no new privileges, never.
 * Written to compile as both C and C++. SPDX-License-Identifier: GPL-2.0-or-later */
#ifndef DOODLE_AV_SANDBOX_H
#define DOODLE_AV_SANDBOX_H

#include <errno.h>
#include <fcntl.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>
#include <unistd.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <sys/prctl.h>
#include <sys/resource.h>
#include <sys/syscall.h>

#if defined(__x86_64__)
#define DOODLE_AUDIT_ARCH AUDIT_ARCH_X86_64
#elif defined(__aarch64__)
#define DOODLE_AUDIT_ARCH AUDIT_ARCH_AARCH64
#else
#error "Doodle Antivirus is built for x86_64 and arm64"
#endif

/* Landlock (same numbers on every architecture) */
#define DLL_CREATE 444
#define DLL_ADD 445
#define DLL_RESTRICT 446
#define DLL_VERSION (1U << 0)
#define DLL_RULE_PATH 1

#define DLL_READ_FILE (1ULL << 2)
#define DLL_READ_DIR (1ULL << 3)

struct doodle_ll_ruleset {
    uint64_t fs;
    uint64_t net;
};

struct __attribute__((packed)) doodle_ll_path {
    uint64_t allowed;
    int32_t fd;
};

static int doodle_ll_rule(int ruleset, const char *path, uint64_t access) {
    int fd = open(path, O_PATH | O_CLOEXEC);
    if (fd < 0) return -1;
    struct doodle_ll_path rule;
    rule.allowed = access;
    rule.fd = fd;
    int r = (int)syscall(DLL_ADD, ruleset, DLL_RULE_PATH, &rule, 0);
    close(fd);
    return r;
}

/* Read anywhere; write only under `scratch` (may be NULL); no TCP bind or connect (Landlock ABI 4+). */
static int doodle_landlock(const char *scratch) {
    long abi = syscall(DLL_CREATE, NULL, 0, DLL_VERSION);
    if (abi < 1) return -1; /* not available: seccomp still applies */
    uint64_t fs = (1ULL << 13) - 1;   /* ABI 1 */
    if (abi >= 2) fs |= 1ULL << 13;   /* REFER */
    if (abi >= 3) fs |= 1ULL << 14;   /* TRUNCATE */
    if (abi >= 5) fs |= 1ULL << 15;   /* IOCTL_DEV */
    struct doodle_ll_ruleset attr;
    attr.fs = fs;
    attr.net = abi >= 4 ? 3 : 0;      /* BIND_TCP | CONNECT_TCP, with no ports allowed */
    int rs = (int)syscall(DLL_CREATE, &attr, sizeof attr, 0);
    if (rs < 0) return -1;
    doodle_ll_rule(rs, "/", DLL_READ_FILE | DLL_READ_DIR);
    if (scratch) doodle_ll_rule(rs, scratch, fs);
    prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0);
    int r = (int)syscall(DLL_RESTRICT, rs, 0);
    close(rs);
    return r;
}

static int doodle_seccomp(void) {
    static const int deny[] = {
        SYS_execve, SYS_execveat, SYS_socket, SYS_connect, SYS_bind, SYS_listen, SYS_accept4, SYS_ptrace,
        SYS_process_vm_readv, SYS_process_vm_writev, SYS_mount, SYS_umount2, SYS_pivot_root, SYS_chroot,
        SYS_unshare, SYS_setns, SYS_kexec_load, SYS_init_module, SYS_finit_module, SYS_delete_module, SYS_bpf,
        SYS_perf_event_open, SYS_keyctl, SYS_add_key, SYS_request_key, SYS_personality, SYS_userfaultfd,
        SYS_io_uring_setup, SYS_memfd_create, SYS_open_by_handle_at, SYS_name_to_handle_at,
#ifdef SYS_accept
        SYS_accept,
#endif
#ifdef SYS_fsopen
        SYS_fsopen, SYS_fsmount, SYS_move_mount, SYS_open_tree,
#endif
#ifdef SYS_pidfd_getfd
        SYS_pidfd_getfd,
#endif
    };
    enum { N = sizeof deny / sizeof deny[0] };
    struct sock_filter f[N + 8];
    unsigned i = 0;
    f[i++] = (struct sock_filter)BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, arch));
    f[i++] = (struct sock_filter)BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, DOODLE_AUDIT_ARCH, 1, 0);
    f[i++] = (struct sock_filter)BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS);
    f[i++] = (struct sock_filter)BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, nr));
#if defined(__x86_64__)
    /* the x32 calling convention is another way in: refuse all of it */
    f[i++] = (struct sock_filter)BPF_JUMP(BPF_JMP | BPF_JGE | BPF_K, 0x40000000, (unsigned char)(N + 1), 0);
#endif
    for (unsigned k = 0; k < N; k++)
        f[i++] = (struct sock_filter)BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, (uint32_t)deny[k], (unsigned char)(N - k), 0);
    f[i++] = (struct sock_filter)BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW);
    f[i++] = (struct sock_filter)BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | (EPERM & SECCOMP_RET_DATA));
    struct sock_fprog prog;
    prog.len = (unsigned short)i;
    prog.filter = f;
    if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)) return -1;
    return prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &prog);
}

/* memory_limit: bytes of address space (0 = leave as is). Returns 0 if the seccomp half is in place. */
static int doodle_lockdown(const char *scratch, uint64_t memory_limit) {
    struct rlimit no = {0, 0};
    setrlimit(RLIMIT_CORE, &no);
    prctl(PR_SET_DUMPABLE, 0, 0, 0, 0);
    if (memory_limit) {
        struct rlimit as;
        as.rlim_cur = as.rlim_max = memory_limit;
        setrlimit(RLIMIT_AS, &as);
    }
    doodle_landlock(scratch);
    return doodle_seccomp();
}

#endif
