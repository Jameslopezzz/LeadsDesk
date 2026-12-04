/* API client: talks only to the PHP backend (never to the database directly). */
class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

async function api(method, path, body) {
  const opts = { method, credentials: "same-origin", headers: { Accept: "application/json" } };
  if (method !== "GET") {
    opts.headers["Content-Type"] = "application/json";
    opts.headers["X-Requested-With"] = "XMLHttpRequest";
    if (S.csrf) opts.headers["X-CSRF-Token"] = S.csrf;
    opts.body = JSON.stringify(body ?? {});
  }
  let res;
  try {
    res = await fetch("api" + path, opts);
  } catch {
    throw new ApiError("Cannot reach the server. Check your connection and try again.", 0);
  }
  let data = null;
  try {
    data = await res.json();
  } catch {}
  if (!res.ok) {
    const err = new ApiError((data && data.error) || "Request failed (" + res.status + ")", res.status);
    if (res.status === 401 && path !== "/auth/login") sessionExpired();
    throw err;
  }
  return data;
}

const GET = (p) => api("GET", p),
  POST = (p, b) => api("POST", p, b),
  PUT = (p, b) => api("PUT", p, b);
