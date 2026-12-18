import { UPDATE_TEXT, updateErrorCode, updateErrorMessage, updateErrorNeedsPerson } from "./update-errors.mjs";
import { detailFields, updateWords } from "./update-words.mjs";
import { updateReady } from "./update-ready.mjs";

const said = (error) => {
  const code = updateErrorCode(error);
  return code ? { messageCode: code } : error?.messageKey ? { messageKey: error.messageKey, ...(error.messageParams ? { messageParams: error.messageParams } : {}) } : {};
};

/** electron-updater's GitHub provider gives the release body (HTML); a multi-release feed gives [{ version, note }]. */
export function releaseNotesText(notes) {
  const text = typeof notes === "string"
    ? notes
    : Array.isArray(notes)
      ? notes.map((entry) => (typeof entry?.note === "string" ? entry.note : "")).filter(Boolean).join("\n")
      : "";
  const trimmed = text.trim();
  return trimmed ? trimmed.slice(0, 8000) : undefined;
}

/** True when `candidate` is a higher release than `base` (dotted numbers; a prerelease sorts below its release). */
export function isNewerVersion(candidate, base) {
  if (typeof candidate !== "string" || typeof base !== "string") return false;
  const parse = (version) => {
    const [core, pre] = version.trim().replace(/^v/, "").split("+")[0].split(/-(.*)/s);
    return { nums: core.split(".").map((part) => Number.parseInt(part, 10) || 0), pre: pre ?? "" };
  };
  const a = parse(candidate);
  const b = parse(base);
  for (let i = 0; i < Math.max(a.nums.length, b.nums.length); i += 1) {
    const diff = (a.nums[i] ?? 0) - (b.nums[i] ?? 0);
    if (diff) return diff > 0;
  }
  if (a.pre === b.pre) return false;
  if (!a.pre) return true;
  if (!b.pre) return false;
  return a.pre.localeCompare(b.pre, "en", { numeric: true }) > 0;
}

/** Consecutive background failures before an unreachable release feed becomes a visible notice. */
export const QUIET_FAILURES_BEFORE_NOTICE = 3;

// `elevatedInstall` (Ubuntu .deb, electron/elevated-install.mjs) resolves { ok } or { ok: false, reason, detail }; `relaunch` reopens the app after it.
// Anything but a closed prompt or a checksum failure falls back to `handOffInstall`.
export function createUpdaterCoordinator(
  updater,
  setState,
  { handOffInstall = null, elevatedInstall = null, relaunch = null, createCancellationToken = null, autoUpdate = true, prepare, checkWork } = {},
) {
  let checkOperation = null;
  let downloadedFiles = null;
  let downloadOperation = null;
  let installOperation = null;
  // Squirrel has no cancellation or attempt ID: a retry could consume a failed attempt's late ready event.
  // A staged update, hand-off or failed action stays until the person acts; hourly checks must not replace it.
  let actionOwnsState = false;
  // The downloaded or handed-off update the person has not acted on: { version, patch } (patch restores its card). Hourly checks look for a newer one.
  let staged = null;
  const windows = checkWork && updateReady({ prepare, checkWork, publish: setState, failed: error => routeError(true, error) });
  function downloaded(info) {
    actionOwnsState = true;
    const version = info?.version;
    const ready = extra => {
      staged = { version, patch: { status: "downloaded", version, message: undefined } };
      setState({ status: "downloaded", version, ...extra });
    };
    return windows ? windows.begin(info, ready) : ready();
  }
  const routedErrors = new WeakSet();
  // Hourly checks fail quietly one at a time (offline laptop, a feed still uploading), but a feed that stays
  // unreachable must not leave the app on an old version with no sign of it.
  let quietFailures = 0;
  let channelOperation = null;
  let changingChannel = false;
  const eventsBlocked = () => changingChannel || (!autoUpdate && !checkOperation?.manual && !downloadOperation?.manual && !installOperation);

  const routeError = (manual, error) => {

    const shown = manual || updateErrorNeedsPerson(error);
    actionOwnsState = shown;
    if (error instanceof Error) routedErrors.add(error);
    // A failed replacement cannot fall back to the staged update: electron-updater empties its pending cache before
    // downloading a newer file (DownloadedUpdateHelper), so the old one is gone. It is handled like any other failure;
    // a quiet one goes idle and the next hourly check downloads the newest release again.
    if (downloadOperation?.replacing) downloadedFiles = null;
    windows?.discard();
    staged = null;
    if (downloadOperation) {
      downloadOperation.failed = true;
      clearTimeout(downloadOperation.timer);
    }
    if (checkOperation) checkOperation.failed = true;
    if (installOperation) {
      installOperation.failed = true;
      clearTimeout(installOperation.timer);
      installOperation = null;
    }

    if (!shown) {
      quietFailures += 1;
      if (quietFailures >= QUIET_FAILURES_BEFORE_NOTICE) {
        // The notice does not own the state: hourly checks go on, and the first one that reaches the feed clears it.
        setState({ status: "error", ...updateWords("native.update.checkFailed", { error: updateErrorMessage(error) }), ...said(error) });
        return;
      }
      setState({ status: "idle" });
      return;
    }
    setState({ status: "error", message: updateErrorMessage(error), ...said(error) });
  };

  function handleRejectedOperation(manual, error) {
    if (error instanceof Error && routedErrors.has(error)) return;
    routeError(manual, error);
  }

  function checkOwnsState() {
    return !actionOwnsState && !installOperation && !downloadOperation && !checkOperation?.supersededByDownload;
  }

  updater.on("checking-for-update", () => {
    if (eventsBlocked()) return;
    // The banner shows nothing while checking, so a quiet check must not replace the notice; a manual retry still shows it.
    if (checkOwnsState() && (checkOperation?.manual || quietFailures < QUIET_FAILURES_BEFORE_NOTICE)) setState({ status: "checking" });
  });
  updater.on("update-available", (info) => {
    if (eventsBlocked()) return;
    quietFailures = 0;
    if (checkOperation?.recheck && !downloadOperation && !installOperation && staged && isNewerVersion(info?.version, staged.version)) {
      download(Boolean(checkOperation.manual), {
        version: info?.version,
        releaseNotes: releaseNotesText(info?.releaseNotes),
        percent: undefined,
        message: undefined,
      }, true);
      return;
    }
    if (checkOwnsState()) {
      download(Boolean(checkOperation?.manual), {
        version: info?.version,
        releaseNotes: releaseNotesText(info?.releaseNotes),
        percent: undefined,
        message: undefined,
      });
    }
  });
  updater.on("update-not-available", () => {
    if (eventsBlocked()) return;
    quietFailures = 0;
    if (checkOwnsState()) setState({ status: "idle", checked: true });
  });

  updater.on("error", (error) => {
    if (eventsBlocked()) return;
    // Shared error events do not identify their operation.
    if (checkOperation?.supersededByDownload && !installOperation) return;
    if (checkOperation?.recheck && !checkOperation.manual && !downloadOperation && !installOperation) return;
    const manual = Boolean(installOperation || downloadOperation?.manual || checkOperation?.manual);
    routeError(manual, error);
  });
  updater.on("download-progress", (progress) => {
    if (eventsBlocked()) return;
    if (installOperation || windows?.active()) return;
    setState({ status: "downloading", percent: Math.round(progress?.percent ?? 0) });
  });
  updater.on("update-downloaded", (info) => {
    if (eventsBlocked()) return;
    if (installOperation) return;

    if (downloadOperation) {
      downloadOperation.downloadedInfo = info;

      return;
    }

    if (!windows?.active()) void downloaded(info);
  });

  function check(manual = false) {
    if (windows?.active() && (!staged || manual)) return Promise.resolve();
    if (!manual && !autoUpdate) return Promise.resolve();
    if (changingChannel) return channelOperation;
    if (manual && downloadOperation) downloadOperation.manual = true;
    if (installOperation || (!manual && actionOwnsState && !(staged && !downloadOperation))) return Promise.resolve();
    if (checkOperation) {
      if (manual) checkOperation.manual = true;
      return checkOperation.promise;
    }

    if (manual) actionOwnsState = false;
    const operation = { manual, recheck: !manual && actionOwnsState, supersededByDownload: Boolean(downloadOperation), failed: false, promise: null };
    checkOperation = operation;
    try {
      operation.promise = Promise.resolve(updater.checkForUpdates())
        .catch((error) => {
          if (!operation.failed && !operation.supersededByDownload && !(operation.recheck && !operation.manual)) handleRejectedOperation(operation.manual, error);
        })
        .finally(() => {
          if (checkOperation === operation) checkOperation = null;
        });
    } catch (error) {
      if (!operation.failed && !operation.supersededByDownload && !(operation.recheck && !operation.manual)) handleRejectedOperation(operation.manual, error);
      checkOperation = null;
      operation.promise = Promise.resolve();
    }
    return operation.promise;
  }

  function download(manual, starting, replacing = false) {
    if (installOperation) return;
    if (windows) { windows.discard(); staged = null; }
    if (checkOperation) checkOperation.supersededByDownload = true;

    const operation = { downloadedInfo: null, failed: false, manual, replacing, timer: null, cancellationToken: createCancellationToken?.(), promise: null };
    downloadOperation = operation;
      // Own the state before the request: the first progress event can be seconds away, and no percent reads as "starting".
    setState({ status: "downloading", ...starting });
    try {
      operation.promise = Promise.resolve(updater.downloadUpdate(operation.cancellationToken))
        .then((result) => {
          if (!operation.failed) {
            downloadedFiles = Array.isArray(result) ? result.filter((file) => typeof file === "string") : null;
          }
          if (!operation.failed && operation.downloadedInfo) {
            return downloaded(operation.downloadedInfo);
          }
        })
        .catch((error) => { if (!operation.failed) handleRejectedOperation(operation.manual, error); })
        .finally(() => {
          clearTimeout(operation.timer);
          if (downloadOperation === operation) downloadOperation = null;
        });
    } catch (error) {
      handleRejectedOperation(operation.manual, error);
      downloadOperation = null;
    }
  }

  function install() {
    if (windows?.blocked()) return false;
    if (changingChannel) return;
    if (!staged || installOperation || downloadOperation) return;
    actionOwnsState = true;
    if (elevatedInstall) {
      elevate();
      return;
    }
    if (handOffInstall) {
      handOff();
      return;
    }
    const operation = { failed: false, timer: null };
    installOperation = operation;
    setState({ status: "installing" });
    if (windows) return windows.install(() => launchInstaller(operation), tasks => {
      installOperation = null;
      setState({ status: "downloaded", tasks });
    });
    launchInstaller(operation);
  }

  function launchInstaller(operation) {
    try {
      updater.quitAndInstall(false, true);
    } catch (error) {
      routeError(true, error);
      return;
    }
    watchSlowRestart(operation);
  }

  // quitAndInstall is void and cannot be canceled: a Retry here would arm another native quit callback.
  function watchSlowRestart(operation) {
    if (installOperation !== operation) return;
    operation.timer = setTimeout(() => {
      if (installOperation !== operation) return;
      updater.logger?.warn?.("Update restart handoff exceeded two minutes; keeping installation locked to prevent overlapping retries.");
      setState({ status: "installing", message: UPDATE_TEXT.slowRestart, messageCode: "slowRestart" });
    }, 2 * 60 * 1000);
    operation.timer.unref?.();
  }

  function elevate() {
    const operation = { failed: false, timer: null };
    installOperation = operation;
    setState({ status: "installing", ...updateWords("native.update.installing") });
    Promise.resolve()
      .then(() => elevatedInstall(downloadedFiles, { sha512: updater.downloadedUpdateHelper?.downloadedFileInfo?.sha512 }))
      .then((result) => {
        if (installOperation !== operation) return;
        if (result?.ok) {
          setState({ status: "installing", message: undefined });
          try {
            relaunch?.();
          } catch (error) {
            routeError(true, error);
            return;
          }
          watchSlowRestart(operation);
          return;
        }
        installOperation = null;
        updater.logger?.warn?.(`Elevated install did not finish (${result?.reason}): ${result?.detail}`);
        if (result?.reason === "declined") {
          if (staged) staged = { version: staged.version, patch: { status: "downloaded", version: staged.version, message: undefined } };
          setState({ status: "downloaded", message: undefined });
          return;
        }
        if (result?.reason === "checksum" || !handOffInstall) {
          const words = result?.detail ? { message: result.detail, ...detailFields(result) } : updateWords("native.update.installFailedPlain");
          routeError(true, Object.assign(new Error(words.message), words));
          return;
        }
        handOff(result?.detail, detailFields(result));
      })
      .catch((error) => {
        if (installOperation !== operation) return;
        routeError(true, error);
      });
  }

  // `note` says why the automatic install did not run, when that is why.
  function handOff(note, words = {}) {
    const operation = { failed: false, timer: null };
    installOperation = operation;
    setState({ status: "installing", message: undefined });
    Promise.resolve()
      .then(() => handOffInstall(downloadedFiles))
      .then((patch) => {
        if (installOperation !== operation) return;
        installOperation = null;
        if (staged) staged = { version: staged.version, patch: { status: "handed-off", version: staged.version, message: note, ...words, ...patch } };
        setState({ status: "handed-off", message: note, ...words, ...patch });
      })
      .catch((error) => {
        if (installOperation !== operation) return;
        routeError(true, error);
      });
  }

  /** The downloaded update that `install` would install now by quitting and reopening the app, or null: none is ready,
   * another update action holds it, or it installs through a password prompt or a terminal. */
  function installable() {
    if (windows?.blocked()) return null;
    if (changingChannel) return null;
    if (installOperation || downloadOperation || elevatedInstall || handOffInstall) return null;
    return staged?.patch.status === "downloaded" && typeof staged.version === "string" ? { version: staged.version } : null;
  }

  function changePreferences(apply) {
    if (installOperation || channelOperation) throw new Error("An update action is already running.");
    changingChannel = true;
    if (checkOperation) checkOperation.failed = true;
    if (downloadOperation) {
      downloadOperation.failed = true;
      downloadOperation.cancellationToken?.cancel();
    }
    windows?.discard();
    staged = null;
    downloadedFiles = null;
    actionOwnsState = false;
    quietFailures = 0;
    setState({ status: autoUpdate ? "checking" : "idle", changingChannel: true, checked: false, version: undefined, percent: undefined, releaseNotes: undefined, message: undefined });
    channelOperation = Promise.allSettled([checkOperation?.promise, downloadOperation?.promise]).then(() => {
      apply?.();
      changingChannel = false;
      setState({ status: "idle", changingChannel: false });
      return autoUpdate ? check(true) : undefined;
    }).finally(() => { channelOperation = null; });
    return channelOperation;
  }

  function changeChannel(allowPrerelease) {
    return changePreferences(() => {
      updater.allowPrerelease = allowPrerelease;
      updater.allowDowngrade = false;
    });
  }

  function setAutomaticUpdates(enabled) {
    if (installOperation || channelOperation) throw new Error("An update action is already running.");
    autoUpdate = enabled;
    return enabled ? check() : changePreferences();
  }

  return { check, install, installable, changeChannel, setAutomaticUpdates };
}
