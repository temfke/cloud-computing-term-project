// Microsoft Entra ID sign-in with MSAL.js (window.msal, loaded in index.html).
// Redirect flow: the browser goes to login.microsoftonline.com and comes back.

const PENDING_LOGIN = 'pendingLogin';
let pca;

function request() {
  return { scopes: [window.APP_CONFIG.apiScope] };
}

// Returns the signed-in account (or null) and whether this page load is the
// return from a login redirect.
export async function initAuth() {
  const { clientId, tenantId } = window.APP_CONFIG;
  pca = new msal.PublicClientApplication({
    auth: {
      clientId,
      authority: `https://login.microsoftonline.com/${tenantId}`,
      redirectUri: `${window.location.origin}/`,
      postLogoutRedirectUri: `${window.location.origin}/`,
    },
    cache: { cacheLocation: 'sessionStorage' },
  });
  await pca.initialize();

  const result = await pca.handleRedirectPromise(); // non-null right after a redirect
  const account = result?.account ?? pca.getAllAccounts()[0] ?? null;
  if (account) pca.setActiveAccount(account);

  const justLoggedIn = Boolean(result?.account) && sessionStorage.getItem(PENDING_LOGIN) === '1';
  sessionStorage.removeItem(PENDING_LOGIN);
  return { account, justLoggedIn };
}

export function login() {
  sessionStorage.setItem(PENDING_LOGIN, '1');
  return pca.loginRedirect(request());
}

export function logout() {
  return pca.logoutRedirect({ account: pca.getActiveAccount() });
}

// Access token for our API. MSAL caches and renews it; the API validates it.
export async function getToken() {
  const req = { ...request(), account: pca.getActiveAccount() };
  try {
    return (await pca.acquireTokenSilent(req)).accessToken;
  } catch (err) {
    if (err instanceof msal.InteractionRequiredAuthError) {
      await pca.acquireTokenRedirect(req); // leaves the page
    }
    throw err;
  }
}
