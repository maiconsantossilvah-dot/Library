const params = new URLSearchParams(window.location.hash.slice(1));
const returnUrl = new URL(window.location.href);
returnUrl.hash = "";
window.history.replaceState(null, "", returnUrl.href);
document
  .getElementById("close")
  .addEventListener("click", () => window.close());

const channelId = params.get("channel");
const state = params.get("state");
const iv = params.get("iv");
const result = params.get("result");
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/;

if (
  window.top === window &&
  tokenPattern.test(channelId) &&
  tokenPattern.test(state) &&
  /^[a-zA-Z0-9_-]{16}$/.test(iv) &&
  /^[a-zA-Z0-9_-]+$/.test(result || "")
) {
  const channel = new BroadcastChannel(`vault-oauth:${channelId}`);
  channel.onmessage = ({ data }) => {
    if (data?.type === "close") {
      channel.close();
      window.close();
    }
    if (data?.type === "navigate") {
      let url;
      try {
        url = new URL(data.url);
      } catch {
        return;
      }
      if (
        url.origin === "https://accounts.google.com" &&
        url.pathname === "/o/oauth2/v2/auth"
      ) {
        channel.close();
        window.location.replace(url.href);
      }
    }
  };
  channel.postMessage({ type: "result", state, iv, result });
}
