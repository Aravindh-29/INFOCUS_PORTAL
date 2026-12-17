const channelPrefix = 'infocus-secret-verification';
const popupKey = 'infocus.secretVerificationAttempt';
type VerificationStatus = 'verified' | 'failed';

export function reportMicrosoftVerification(status: VerificationStatus) {
  const attempt = window.sessionStorage.getItem(popupKey);
  if (!attempt) return;
  window.sessionStorage.removeItem(popupKey);
  const message = { attempt, status };
  if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(channelPrefix + ':' + attempt);
    channel.postMessage(message);
    channel.close();
  } else {
    window.opener?.postMessage(message, window.location.origin);
  }
  window.close();
}

export async function verifyInMicrosoftWindow(tenant: string, client: string, signal: AbortSignal) {
  const popup = window.open('about:blank', '_blank', 'popup,width=560,height=740');
  if (!popup) throw new Error('Allow pop-ups for INFOCUS and try Microsoft verification again.');
  let channel: BroadcastChannel | undefined;
  let timeout: number | undefined;
  let receive: ((event: MessageEvent) => void) | undefined;
  let cancel: (() => void) | undefined;
  try {
    const attempt = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2,'0')).join('');
    popup.sessionStorage.setItem(popupKey, attempt);
    popup.document.title = 'Microsoft verification';
    popup.document.body.textContent = 'Opening Microsoft verification…';
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(channelPrefix + ':' + attempt);
      popup.opener = null;
    }
    const response = await fetch('/api/azure', {
      method: 'POST', headers: {'Content-Type':'application/json'}, cache: 'no-store', signal,
      body: JSON.stringify({action:'beginMicrosoftReveal', tenant, client})
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to start Microsoft verification.');
    const destination = new URL(result.url);
    if (destination.origin !== 'https://login.microsoftonline.com') throw new Error('Invalid Microsoft sign-in address.');
    if (popup.closed) throw new Error('The verification window was closed. Try again.');

    await new Promise<void>((resolve, reject) => {
      receive = (event: MessageEvent) => {
        if (event.origin !== window.location.origin || (!channel && event.source !== popup)) return;
        if (event.data?.attempt !== attempt) return;
        if (event.data.status === 'verified') resolve();
        if (event.data.status === 'failed') reject(new Error('Microsoft verification failed. Try again with your authorized Admin account.'));
      };
      if (channel) channel.onmessage = receive;
      else window.addEventListener('message', receive);
      cancel = () => reject(new DOMException('Verification cancelled.', 'AbortError'));
      signal.addEventListener('abort', cancel, {once:true});
      timeout = window.setTimeout(() => reject(new Error('Microsoft verification timed out. Try again.')), 10 * 60_000);
      signal.throwIfAborted();
      popup.location.replace(destination.href);
    });
  } finally {
    if (receive) window.removeEventListener('message', receive);
    if (cancel) signal.removeEventListener('abort', cancel);
    window.clearTimeout(timeout);
    channel?.close();
    popup.close();
  }
}
