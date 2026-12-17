// Loads Meta's JS SDK and runs the two official login flows.
// The business owner signs in on facebook.com in a popup — we never see their password.
let ready = null;

export function loadFacebook(appId, version = 'v21.0') {
  if (ready) return ready;
  ready = new Promise(resolve => {
    window.fbAsyncInit = () => { window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version }); resolve(window.FB); };
    const s = document.createElement('script');
    s.src = 'https://connect.facebook.net/en_US/sdk.js'; s.async = true; s.defer = true; s.crossOrigin = 'anonymous';
    document.body.appendChild(s);
  });
  return ready;
}

/**
 * WhatsApp Embedded Signup.
 * Owner: logs in → picks/creates Business portfolio → WhatsApp Business Account → enters number → OTP.
 * Returns { code, waba_id, phone_number_id } for POST /api/channels/whatsapp/connect.
 */
export async function whatsappEmbeddedSignup({ appId, configId, version }) {
  const FB = await loadFacebook(appId, version);
  let session = {};
  const onMsg = e => {
    if (!/facebook\.com$/.test(new URL(e.origin).hostname)) return;
    try {
      const d = JSON.parse(e.data);
      if (d.type === 'WA_EMBEDDED_SIGNUP' && d.event === 'FINISH') session = d.data; // { phone_number_id, waba_id }
    } catch { /* not ours */ }
  };
  window.addEventListener('message', onMsg);
  try {
    const res = await new Promise(resolve => FB.login(resolve, {
      config_id: configId, response_type: 'code', override_default_response_type: true,
      extras: { setup: {}, featureType: '', sessionInfoVersion: '3' },
    }));
    if (!res.authResponse?.code) throw new Error('Signup was closed before finishing');
    await new Promise(r => setTimeout(r, 600)); // let the FINISH message arrive
    if (!session.phone_number_id) throw new Error('No number was selected');
    return { code: res.authResponse.code, waba_id: session.waba_id, phone_number_id: session.phone_number_id };
  } finally {
    window.removeEventListener('message', onMsg);
  }
}

/** Facebook Login for Pages → returns a short-lived user token; server lists pages with it. */
export async function facebookPagesLogin({ appId, version }) {
  const FB = await loadFacebook(appId, version);
  const res = await new Promise(resolve => FB.login(resolve, {
    scope: 'pages_show_list,pages_messaging,pages_manage_metadata,pages_read_engagement,instagram_basic,instagram_manage_messages,leads_retrieval,pages_manage_ads,business_management',
  }));
  if (!res.authResponse?.accessToken) throw new Error('Facebook login was cancelled');
  return res.authResponse.accessToken;
}
