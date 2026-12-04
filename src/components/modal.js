/**
 * SCRINUS Modal Component
 * Accessible, keyboard-navigable modal dialog system.
 */

export class Modal {
  static _current = null;

  // Removes the live modal AND its document keydown listener. Every close
  // path goes through here: previously only the Escape path removed the
  // listener, so each modal closed by button/backdrop leaked one document
  // keydown handler for the rest of the session (audit 2026-12-04).
  static _teardownCurrent() {
    if (!this._current) return;
    document.removeEventListener('keydown', this._current.onKey);
    this._current.backdrop.remove();
    this._current = null;
  }

  static close() {
    this._teardownCurrent();
  }

  // Replace the body of the currently open modal (design pass WS2): lets a
  // panel open instantly with a progress state and swap in its results
  // when ready. Returns false when no modal is open (e.g. the operator
  // already closed it) — callers treat that as a no-op.
  static updateContent(html) {
    if (!this._current) return false;
    const body = this._current.backdrop.querySelector('.scrinus-modal-body');
    if (!body) return false;
    body.innerHTML = typeof html === 'string' ? html : '';
    if (typeof html !== 'string' && html instanceof HTMLElement) body.appendChild(html);
    return true;
  }

  static open({ title, content, confirmText = 'Confirm', cancelText = 'Cancel', onConfirm, onCancel, width = '560px' }) {
    this._teardownCurrent();

    const backdrop = document.createElement('div');
    backdrop.className = 'scrinus-modal-backdrop';

    const container = document.createElement('div');
    container.className = 'scrinus-modal-container';
    container.style.maxWidth = width;

    container.innerHTML = `
      <div class="scrinus-modal-header">
        <h3>${title}</h3>
        <button class="scrinus-modal-close" aria-label="Close">&times;</button>
      </div>
      <div class="scrinus-modal-body">
        ${typeof content === 'string' ? content : ''}
      </div>
      <div class="scrinus-modal-footer">
        ${cancelText ? `<button class="secondary-button scrinus-modal-cancel">${cancelText}</button>` : ''}
        ${confirmText ? `<button class="primary-button scrinus-modal-confirm">${confirmText}</button>` : ''}
      </div>
    `;

    if (typeof content !== 'string' && content instanceof HTMLElement) {
      container.querySelector('.scrinus-modal-body').appendChild(content);
    }

    backdrop.appendChild(container);
    document.body.appendChild(backdrop);

    let onKey = null;
    const close = () => {
      if (onKey) document.removeEventListener('keydown', onKey);
      if (Modal._current && Modal._current.backdrop === backdrop) Modal._current = null;
      backdrop.classList.add('closing');
      setTimeout(() => backdrop.remove(), 150);
    };

    container.querySelector('.scrinus-modal-close')?.addEventListener('click', () => {
      if (onCancel) onCancel();
      close();
    });

    container.querySelector('.scrinus-modal-cancel')?.addEventListener('click', () => {
      if (onCancel) onCancel();
      close();
    });

    container.querySelector('.scrinus-modal-confirm')?.addEventListener('click', () => {
      if (onConfirm) onConfirm();
      close();
    });

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) {
        if (onCancel) onCancel();
        close();
      }
    });

    onKey = (e) => {
      if (e.key === 'Escape') {
        if (onCancel) onCancel();
        close();
      }
    };
    document.addEventListener('keydown', onKey);
    this._current = { backdrop, onKey };

    return { close };
  }
}
