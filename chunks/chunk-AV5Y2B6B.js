import {
  esc
} from "./chunk-BNP2EWNS.js";
import {
  eventBus
} from "./chunk-OQGNCKKR.js";

// src/components/toast.js
var ToastManager = class {
  constructor() {
    this.container = null;
    this.init();
  }
  init() {
    if (!document.getElementById("scrinus-toast-container")) {
      this.container = document.createElement("div");
      this.container.id = "scrinus-toast-container";
      this.container.className = "scrinus-toast-container";
      document.body.appendChild(this.container);
    } else {
      this.container = document.getElementById("scrinus-toast-container");
    }
    eventBus.on("toast:notify", (payload) => this.show(payload));
  }
  show(payload) {
    const { type = "info", title = "", message = "", duration = 3500 } = typeof payload === "string" ? { message: payload } : payload || {};
    if (!this.container) this.init();
    const toast = document.createElement("div");
    toast.className = `scrinus-toast scrinus-toast-${type}`;
    const icon = type === "success" ? "\u2713" : type === "danger" ? "\u26A0" : type === "warning" ? "\u25B2" : "\u2139";
    toast.innerHTML = `
      <div class="scrinus-toast-icon">${icon}</div>
      <div class="scrinus-toast-content">
        ${title ? `<strong>${esc(title)}</strong>` : ""}
        <span>${esc(message)}</span>
      </div>
      <button class="scrinus-toast-close">&times;</button>
    `;
    toast.querySelector(".scrinus-toast-close").addEventListener("click", () => {
      toast.remove();
    });
    this.container.appendChild(toast);
    setTimeout(() => {
      toast.classList.add("fading");
      setTimeout(() => toast.remove(), 250);
    }, duration);
  }
};
var toastManager = new ToastManager();

export {
  toastManager
};
