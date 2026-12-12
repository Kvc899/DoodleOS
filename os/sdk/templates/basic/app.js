import { $ } from '/_doodle/ui.js';

// Everything an app needs is on window.doodle: storage, files, the AI, notifications… (see doodle.d.ts).
const opens = (await doodle.storage.get('opens', 0)) + 1;
await doodle.storage.set('opens', opens);
$('#title').textContent = `Hello from ${doodle.app.name}`;
const show = n => { $('#count').textContent = n === 1 ? 'For the first time' : `${n} times`; };
show(opens);
$('#again').addEventListener('click', async () => {
  const n = (await doodle.storage.get('opens', 0)) + 1;
  await doodle.storage.set('opens', n);
  show(n);
});
