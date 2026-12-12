# Doodle Antivirus engines. `make` builds both; `make check` runs them on test files.
#   doodle-avscan  C, links libclamav (Debian: libclamav-dev)
#   doodle-avheur  C++17, links zlib (zlib1g-dev)
# Hardened like Debian's own packages: fortify, stack protector and clash protection, full RELRO, PIE, CET/BTI.
CC ?= cc
CXX ?= c++
MACHINE := $(shell $(CC) -dumpmachine)
ifneq (,$(findstring x86_64,$(MACHINE)))
  ARCHFLAGS := -fcf-protection=full
else ifneq (,$(findstring aarch64,$(MACHINE)))
  ARCHFLAGS := -mbranch-protection=standard
endif
HARDEN := -O2 -g0 -Wall -Wextra -Wformat=2 -Werror=format-security -D_FORTIFY_SOURCE=3 -fstack-protector-strong \
          -fstack-clash-protection -fPIE $(ARCHFLAGS)
LDHARDEN := -pie -Wl,-z,relro,-z,now,-z,noexecstack,--as-needed

all: doodle-avscan doodle-avheur

doodle-avscan: doodle-avscan.c sandbox.h
	$(CC) -std=gnu11 $(HARDEN) $(CFLAGS) $(shell pkg-config --cflags libclamav) -o $@ $< $(LDHARDEN) $(LDFLAGS) $(shell pkg-config --libs libclamav)

doodle-avheur: doodle-avheur.cpp sandbox.h
	$(CXX) -std=c++17 $(HARDEN) $(CXXFLAGS) -o $@ $< $(LDHARDEN) $(LDFLAGS) -lz

check: doodle-avheur
	DOODLE_AVHEUR=$(CURDIR)/doodle-avheur python3 -m unittest discover -s ../tests -p 'test_antivirus.py'

install: all
	install -Dm755 doodle-avscan $(DESTDIR)/usr/lib/doodle/doodle-avscan
	install -Dm755 doodle-avheur $(DESTDIR)/usr/lib/doodle/doodle-avheur

clean:
	rm -f doodle-avscan doodle-avheur

.PHONY: all check install clean
