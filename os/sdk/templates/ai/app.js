import { $ } from '/_doodle/ui.js';

const go = $('#go'), out = $('#out');
go.addEventListener('click', async () => {
  const text = $('#text').value.trim();
  if (!text) return;
  go.disabled = true;
  out.textContent = '';
  try {
    // The first time, DoodleOS asks the person whether this app may use the AI (with the purpose from doodle.json).
    await doodle.ai.ask(text, {
      system: 'Summarize the user’s text in three short bullet points. Plain language.',
      onToken: t => { out.textContent += t; },
    });
  } catch (e) {
    out.textContent = e.message === 'denied' ? 'Allow the AI in Settings › Privacy & Security to use this app.' : `Couldn’t summarize: ${e.message}`;
  } finally {
    go.disabled = false;
  }
});
