/*! © 2026 slashwhat. MIT License. */
// Keep validation understandable without relying on the input's color.
let nextErrorId = 0;

// Associate a reusable live message with its field while leaving the draft editable.
export function setInputFeedback(input, message = '') {
  let feedback = document.getElementById(input.getAttribute('aria-describedby'));
  if (!feedback && message) {
    feedback = document.createElement('span');
    feedback.id = `input-error-${++nextErrorId}`;
    feedback.className = 'input-error-message';
    feedback.setAttribute('aria-live', 'polite');
    input.insertAdjacentElement('afterend', feedback);
    input.setAttribute('aria-describedby', feedback.id);
  }
  input.setAttribute('aria-invalid', String(Boolean(message)));
  if (feedback) { feedback.textContent = message; feedback.hidden = !message; }
  return !message;
}
