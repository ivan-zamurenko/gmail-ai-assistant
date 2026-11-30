/**
 * popup/statusHelper.js
 * =====================
 * Shared helper for updating status dots and message elements.
 */

export function setStatus(dot, label, messageElement, state, text, detail) {
  dot.className   = 'status__dot';
  messageElement.hidden    = true;
  messageElement.className = 'message';

  switch (state) {
    case 'running':
      dot.classList.add('status__dot--running');
      label.textContent = text ?? 'Running...';
      break;
    case 'error':
      dot.classList.add('status__dot--error');
      label.textContent = 'Error';
      messageElement.textContent = text ?? 'Something went wrong.';
      messageElement.classList.add('message--error');
      messageElement.hidden = false;
      break;
    case 'done':
      label.textContent = text ?? 'Done';
      if (detail) {
        messageElement.textContent = detail;
        messageElement.hidden = false;
      }
      break;
    default:
      label.textContent = text ?? 'Idle';
  }
}
