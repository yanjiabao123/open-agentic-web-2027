// Mounts the Open Agentic Web runtime inside CompeteMesh.
// Also provides custom accessible confirmation dialogs for irreversible actions
// and wires Quick Try Prompt Chips to the runtime chat input.
import { App } from "./js/app.js";

export class AssistantMount {
  static GREETING =
    "Welcome to CompeteMesh v3.0 (preloaded projects are Sample / Demo Data). Ask me to inspect deadlines, find a contest and build a board, audit pitch claims, recommend a BYOK model, or seal a SHA-256 receipt.";

  static DIALOGS = {
    seal_submission_pack: {
      title: "Seal this readiness snapshot?",
      sentence:
        "This saves an immutable local snapshot record and digest in your browser storage. Nothing is uploaded or submitted to Devpost.",
      confirm: "Seal snapshot",
      decline: "Keep editing",
    },
    reset_demo_workspace: {
      title: "Reset workspace to Sample / Demo Data?",
      sentence:
        "This replaces all tasks, checklist edits, Q&A notes, and sealed snapshots in this browser with the initial Sample / Demo Data.",
      confirm: "Reset demo data",
      decline: "Keep current workspace",
    },
  };

  static async start() {
    const status = document.querySelector("#assistant-status");
    const siteBase = new URL("./", import.meta.url).href;
    AssistantMount.bindPromptChips();
    try {
      const { boot } = await import("./runtime/index.js");
      const booted = await boot("#agent-app", {
        originUrl: siteBase,
        sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
      });
      AssistantMount.engine = booted.engine;
      AssistantMount.defaultReview = booted.engine.onActionConfirm;
      booted.engine.onActionConfirm = AssistantMount.review;
      AssistantMount.defaultConsent = booted.engine.onConsent;
      booted.engine.onConsent = AssistantMount.consent;

      const needsKey = AssistantMount.needsKey(booted.engine);
      if (status) {
        status.textContent = needsKey
          ? "Assistant ready — add your AI provider key in AI model settings below to run the 5-agent network."
          : "Assistant connected to this CompeteMesh workspace.";
      }
      if (!needsKey) {
        AssistantMount.greet();
      }
      AssistantMount.watchConnectionStatus(booted.engine, status);
      return booted.engine;
    } catch (error) {
      if (status) {
        status.textContent =
          "The assistant could not load. You can still use the manual workspace panels on the left.";
      }
      console.error("Assistant startup failed", error);
      return null;
    }
  }

  static bindPromptChips() {
    const chips = document.querySelectorAll(".prompt-chip[data-prompt]");
    for (const chip of chips) {
      chip.addEventListener("click", () => {
        const prompt = chip.getAttribute("data-prompt") || "";
        const input = document.querySelector("#ns-input");
        if (!prompt || !input) return;
        input.value = prompt;
        input.dispatchEvent(new Event("input", { bubbles: true }));
        const hasKey = AssistantMount.engine && !AssistantMount.needsKey(AssistantMount.engine);
        if (hasKey) {
          document.querySelector(".ns-send")?.click();
          return;
        }
        const settings = document.querySelector(".assistant-settings");
        if (settings) {
          settings.open = true;
          settings.scrollIntoView?.({ behavior: "smooth", block: "center" });
        }
        input.focus();
        App.page.notifyUi({
          message: "Prompt loaded — add a BYOK key in AI model settings to run live.",
        });
      });
    }
  }

  static watchConnectionStatus(engine, statusEl) {
    if (!statusEl || typeof MutationObserver !== "function") return;
    const host = document.querySelector("#agent-app");
    if (!host) return;
    const sync = () => {
      const badge = host.querySelector(".ns-llmbadge");
      const ready =
        badge?.classList.contains("real") ||
        badge?.classList.contains("mock") ||
        (engine && !AssistantMount.needsKey(engine));
      if (ready) {
        statusEl.textContent = "Assistant connected — ready to run the 5-agent network.";
        const first = document.querySelector("#ns-msgs .ns-msg.bot");
        if (first && /connect an AI provider/i.test(first.textContent || "")) {
          first.textContent = AssistantMount.GREETING;
        }
      }
    };
    const obs = new MutationObserver(sync);
    obs.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  }

  static needsKey(engine) {
    return (
      !engine ||
      (!engine.mockLLM &&
        !engine.publisherFundedLLM &&
        (!engine.byokKey || engine.byokKey === "demo"))
    );
  }

  static greet() {
    const first = document.querySelector("#ns-msgs .ns-msg.bot");
    if (first) {
      first.textContent = AssistantMount.GREETING;
    }
  }

  static async confirmAction(action, args = {}) {
    const pageOrigin = typeof document !== "undefined" && document.URL
      ? new URL(document.URL).origin
      : "http://localhost";
    const item = {
      action,
      origin: pageOrigin,
      effect: "irreversible",
      arguments: args,
    };
    const content = AssistantMount.dialogContent(item);
    if (content.refusal) {
      App.page.showBoardFeedback(content.refusal);
      return false;
    }
    return new Promise(AssistantMount.openDialog.bind(null, content));
  }

  static async review(items) {
    let confirmed = false;
    const pageOrigin = new URL(document.URL).origin;
    if (items.length > 1) {
      for (const item of items) {
        if (item.origin === pageOrigin && Object.hasOwn(AssistantMount.DIALOGS, item.action)) {
          throw new Error(
            `Nothing ran. "${AssistantMount.DIALOGS[item.action].confirm}" needs its own confirmation, so ask the assistant to do that on its own.`,
          );
        }
      }
    }
    const own = items.length === 1 && items[0].origin === pageOrigin;
    if (own && Object.hasOwn(AssistantMount.DIALOGS, items[0].action)) {
      const content = AssistantMount.dialogContent(items[0]);
      if (content.refusal) {
        throw new Error(content.refusal);
      }
      confirmed = await new Promise(AssistantMount.openDialog.bind(null, content));
    } else {
      confirmed = await AssistantMount.defaultReview(items);
    }
    AssistantMount.keepFocusInChat();
    return confirmed;
  }

  static async consent(info) {
    const answer = AssistantMount.defaultConsent(info);
    const cards = document.querySelectorAll("#ns-msgs .ns-consent");
    const card = cards[cards.length - 1];
    const title = card ? card.querySelector(".ns-consent-title") : null;
    if (title) {
      card.setAttribute("role", "group");
      card.setAttribute("aria-label", title.textContent);
      const active = document.activeElement;
      if (!active || active === document.body || active.closest("#agent-app")) {
        title.tabIndex = -1;
        title.focus();
      }
    }
    const decision = await answer;
    AssistantMount.keepFocusInChat();
    return decision;
  }

  static dialogContent(item) {
    let details = {};
    try {
      details = AssistantMount.reviewDetails(item.action, item.arguments) || {};
    } catch (error) {
      console.error("Could not prepare dialog details", error);
    }
    return {
      ...AssistantMount.DIALOGS[item.action],
      action: item.action,
      details,
      refusal: details.refusal,
      exact: `${item.action} on ${item.origin} (${item.effect})\n${JSON.stringify(item.arguments, null, 2)}`,
    };
  }

  static reviewDetails(action, args) {
    if (action === "seal_submission_pack") {
      const check = App.page.checkSealSubmission(args);
      if (!check.ok) return { refusal: check.reason };
      return {
        Project: check.project.name,
        "Snapshot label": check.label,
        "Project version": String(check.project.version),
        "Readiness score": `${check.score}/100 (${check.verdict})`,
        Summary: check.summary,
        "Digest preview": check.digest,
      };
    }
    if (action === "reset_demo_workspace") {
      const check = App.page.checkResetWorkspace(args);
      if (!check.ok) return { refusal: check.reason };
      return {
        "Active project": check.activeProjectName,
        "Current version": String(check.currentVersion),
        "Tasks to replace": String(check.taskCount),
        "Sealed snapshots to clear": String(check.sealedCount),
      };
    }
    return {};
  }

  static openDialog(content, resolve) {
    const dialog = document.createElement("dialog");
    dialog.className = "assistant-review";
    dialog.setAttribute("aria-labelledby", "assistant-review-title");

    const heading = document.createElement("h2");
    heading.id = "assistant-review-title";
    heading.textContent = content.title;
    heading.tabIndex = -1;
    heading.autofocus = true;

    const sentence = document.createElement("p");
    sentence.textContent = content.sentence;
    dialog.append(heading, sentence);

    const exact = document.createElement("details");
    const exactLabel = document.createElement("summary");
    exactLabel.textContent = "Technical details";
    const exactText = document.createElement("pre");
    exactText.textContent = content.exact;
    exact.append(exactLabel, exactText);

    const entries = Object.entries(content.details);
    if (entries.length) {
      const list = document.createElement("dl");
      for (const [label, value] of entries) {
        const dt = document.createElement("dt");
        dt.textContent = label;
        const dd = document.createElement("dd");
        dd.textContent = String(value);
        list.append(dt, dd);
      }
      dialog.append(list);
    } else {
      exact.open = true;
    }

    const confirmButton = document.createElement("button");
    confirmButton.type = "button";
    confirmButton.className = content.action === "reset_demo_workspace" ? "btn btn-danger" : "btn";
    confirmButton.textContent = content.confirm;
    confirmButton.addEventListener("click", dialog.close.bind(dialog, "confirm"));

    const declineButton = document.createElement("button");
    declineButton.type = "button";
    declineButton.className = "btn assistant-decline";
    declineButton.textContent = content.decline;
    declineButton.addEventListener("click", dialog.close.bind(dialog, "decline"));

    dialog.addEventListener("close", () => {
      const outcome = dialog.returnValue;
      dialog.returnValue = "";
      dialog.remove();
      resolve(outcome === "confirm");
    });

    dialog.append(exact, confirmButton, declineButton);
    document.body.append(dialog);
    dialog.showModal();
  }

  static keepFocusInChat() {
    if (document.activeElement === document.body || document.activeElement === null) {
      document.querySelector("#ns-input")?.focus();
    }
  }
}

if (typeof window !== "undefined") {
  App.page.setConfirmHandler((action, args) => AssistantMount.confirmAction(action, args));
  await AssistantMount.start();
}
