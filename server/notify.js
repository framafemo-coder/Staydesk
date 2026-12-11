// Reminder delivery. Right now this only logs the message, so nothing is
// actually sent. To send real WhatsApp or SMS messages, call your provider
// (for example Twilio or the WhatsApp Business API) here and return 'sent'
// or 'failed'. The rest of the app does not need to change.
function sendReminder({ to, message }) {
  if (process.env.NODE_ENV !== 'test') {
    console.log('[reminder not sent: no provider configured] to=' + (to || '(no phone number)') + ' message=' + message);
  }
  return 'logged_only';
}

module.exports = { sendReminder };
