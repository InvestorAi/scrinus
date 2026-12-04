/**
 * SCRINUS Toast Notification System
 * Non-blocking status updates and operator feedback.
 */

import { eventBus } from '../core/eventBus.js';
import { esc } from '../core/html.js';

class ToastManager {
  constructor() {
    this.container = null;
    this.init();
  }

  init() {
    if (!document.getElementById('scrinus-toast-container')) {
      this.container = document.createElement('div');
      this.container.id = 'scrinus-toast-container';
      this.container.className = 'scrinus-toast-container';
      document.body.appendChild(this.container);
    } else {
      this.container = document.getElementById('scrinus-toast-container');
    }

    eventBus.on('toast:notify', (payload) => this.show(payload));
  }

  show(payload) {
    // Two call conventions exist across the app (design pass WS2, found
    // live 2026-12-04): the eventBus path passes { type, title, message },
    // but 156 direct call sites pass a plain string — which the old
    // object-destructuring signature silently reduced to an EMPTY toast
    // (icon + close button, no text). That was the owner's "notifications
    // are just showing blank". Accept both forms.
    const { type = 'info', title = '', message = '', duration = 3500 } =
      typeof payload === 'string' ? { message: payload } : (payload || {});
    if (!this.container) this.init();

    const toast = document.createElement('div');
    toast.className = `scrinus-toast scrinus-toast-${type}`;

    const icon = type === 'success' ? '✓' : type === 'danger' ? '⚠' : type === 'warning' ? '▲' : 'ℹ';

    toast.innerHTML = `
      <div class="scrinus-toast-icon">${icon}</div>
      <div class="scrinus-toast-content">
        ${title ? `<strong>${esc(title)}</strong>` : ''}
        <span>${esc(message)}</span>
      </div>
      <button class="scrinus-toast-close">&times;</button>
    `;

    toast.querySelector('.scrinus-toast-close').addEventListener('click', () => {
      toast.remove();
    });

    this.container.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('fading');
      setTimeout(() => toast.remove(), 250);
    }, duration);
  }
}

export const toastManager = new ToastManager();

