// One live connection to doodled shared by every page in this web process.
// (WebKit allows only 6 connections per host; four shell surfaces each holding their own would starve page loads.)
const ports = new Set();
let es = null;
function connect() {
  es = new EventSource('/api/events');
  es.onmessage = m => { for (const p of ports) p.postMessage(m.data); };
  es.onerror = () => {                       // e.g. doodled restarted with a new session
    if (es.readyState !== EventSource.CLOSED) return;
    for (const p of ports) p.postMessage('{"type":"_lost"}');     // pages check their session (and renew it) …
    setTimeout(connect, 1500);                                     // … before this tries again with the new one
  };
}
onconnect = e => {
  const p = e.ports[0];
  ports.add(p);
  p.onmessage = m => { if (m.data === 'bye') ports.delete(p); };
  p.start();
  if (!es) connect();
};
