/**
 * Alert dispatchers for Resend (Email) and Telegram Bot API.
 * Both fail cleanly when secrets are not configured in local dev.
 */

export async function dispatchEmailAlert(env, to, subject, text) {
  if (!env.RESEND_API_KEY || !to) return { sent: false, reason: 'unconfigured' };
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: env.ALERT_FROM_EMAIL || 'alerts@kithkey.example',
      to: [to],
      subject,
      text,
    }),
  });
  return { sent: res.ok, status: res.status };
}

export async function dispatchTelegramAlert(env, chatId, text) {
  if (!env.TELEGRAM_BOT_TOKEN || !chatId) return { sent: false, reason: 'unconfigured' };
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, text }),
  });
  return { sent: res.ok, status: res.status };
}
