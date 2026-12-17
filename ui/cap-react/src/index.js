import { createRoot } from "react-dom/client";
import store, { history } from "./store/configureStore";
import Root from "./antd/Root";
import * as Sentry from "@sentry/react";
import { getConfigFor } from "./config";

// import "antd/dist/reset.css";
import "./style.less";

const SENTRY_UI_DSN =
  getConfigFor("SENTRY_UI_DSN") || import.meta.env.VITE_SENTRY_DSN;
const ENV = getConfigFor("ENV") || import.meta.env.VITE_SENTRY_ENVIRONMENT;

/**
 * Chrome iOS (CriOS) and the Google app (GSA) inject their own minified scripts in the page
 * (probably the automatic translation of pages in a foreign locale). They throw errors
 * with 2-3 characters messages and no frame in our bundle. We drop only those exact messages
 * on those browsers, so real errors are still reported.
 */
const GOOGLE_IOS_USER_AGENT = /CriOS|GSA\//;
const GOOGLE_IOS_INJECTED_ERRORS = ["ra", "Na", "Ma`prod"];

function dropGoogleIosInjectedErrors(event) {
  const value = event.exception?.values?.[0]?.value;
  if (
    GOOGLE_IOS_USER_AGENT.test(navigator.userAgent) &&
    GOOGLE_IOS_INJECTED_ERRORS.includes(value)
  ) {
    return null;
  }
  return event;
}

/**
 * 407 (Proxy Authentication Required) is returned by a proxy on the user's network,
 * never by CAP, so there is nothing for us to fix.
 */
function dropProxyAuthRequiredErrors(event) {
  const value = event.exception?.values?.[0]?.value;
  if (/^Request failed with status code 407$/.test(value)) {
    return null;
  }
  return event;
}

/**
 * Some script injected in the page (not ours, not a bundled dependency) dispatches a
 * fake `unhandledrejection` CustomEvent on window. A real rejection is a trusted
 * PromiseRejectionEvent, so `isTrusted: false` identifies these. They have no stack
 * and no reason, so there is nothing actionable in them.
 */
function dropSyntheticUnhandledRejections(event) {
  const type = event.exception?.values?.[0]?.type;
  const serialized = event.extra?.__serialized__;
  if (type === "CustomEvent" && serialized?.isTrusted === false) {
    return null;
  }
  return event;
}

function beforeSend(event) {
  return (
    dropGoogleIosInjectedErrors(event) &&
    dropProxyAuthRequiredErrors(event) &&
    dropSyntheticUnhandledRejections(event)
  );
}

if (SENTRY_UI_DSN && ENV) {
  Sentry.init({
    dsn: SENTRY_UI_DSN,
    environment: ENV,
    release: import.meta.env.VITE_SENTRY_RELEASE,
    ignoreErrors: [
      "ResizeObserver loop limit exceeded",
      "ResizeObserver loop completed with undelivered notifications",
      /Object Not Found Matching Id:\d+, MethodName:update, ParamCount:\d+/,
      /Invalid call to runtime\.sendMessage\(\)\. Tab not found\./,
      /^(TypeError: )?Load failed$/,
      /^(Error: )?uncaught exception: undefined$/,
      /^(TypeError: )?Failed to resolve module specifier/,
    ],
    denyUrls: [
      /^chrome-extension:\/\//i,
      /^moz-extension:\/\//i,
      /^safari-(web-)?extension:\/\//i,
      /^\/\/hidden\/$/,
    ],
    beforeSend,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: {
        request: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
        response: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
      },
      httpBodies: [],
      urlQueryParams: { deny: ["forwarded", "-ip", "remote-", "via", "-user"] },
      graphQL: { document: false, variables: false },
    },
  });
}

const container = document.getElementById("app");
const root = createRoot(container);

root.render(<Root store={store} history={history} />);
