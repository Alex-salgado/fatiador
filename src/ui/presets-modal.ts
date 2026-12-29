import {
  decodePortablePresets,
  encodePortablePresets,
  generateQrDataUrl,
  type PortableBundle,
} from '../contract/portability';
import type { PresetItem, PresetStore } from '../contract/presets';
import type { ContractV1 } from '../contract/schema';

export interface PresetsModalOptions {
  store: PresetStore;
  activeContract: ContractV1;
  incomingBundle?: PortableBundle | null;
  onApplyContract: (contract: ContractV1) => void;
  onStoreChanged: () => void;
  onClose: () => void;
}

let activeClosePresetsModal: (() => void) | null = null;

export function openPresetsModal(opts: PresetsModalOptions): void {
  activeClosePresetsModal?.();

  const backdrop = document.createElement('div');
  backdrop.id = 'fatiador-presets-modal';
  backdrop.className = 'modal-backdrop';

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') closeModal();
  };
  const detachKeyListener = (): void => {
    document.removeEventListener('keydown', onKeyDown);
  };
  const closeModal = (): void => {
    detachKeyListener();
    backdrop.remove();
    if (activeClosePresetsModal === closeModal) {
      activeClosePresetsModal = null;
    }
    opts.onClose();
  };
  activeClosePresetsModal = () => {
    detachKeyListener();
    backdrop.remove();
    activeClosePresetsModal = null;
  };
  document.addEventListener('keydown', onKeyDown);

  backdrop.onclick = (e) => {
    if (e.target === backdrop) closeModal();
  };

  const card = document.createElement('div');
  card.className = 'modal-card';
  backdrop.appendChild(card);

  // Alvo selecionado para exportação (permite escolher perfil específico ou todos)
  let exportTarget = 'current';

  const render = (): void => {
    card.innerHTML = '';
    const state = opts.store.getState();

    const header = document.createElement('div');
    header.style.display = 'flex';
    header.style.justifyContent = 'space-between';
    header.style.alignItems = 'center';
    const title = document.createElement('h2');
    title.style.margin = '0';
    title.style.fontSize = '15px';
    title.textContent = opts.incomingBundle ? 'Importar Presets' : 'Presets & Portabilidade (100% local)';
    const closeBtn = document.createElement('button');
    closeBtn.className = 'btn btn-sm';
    closeBtn.textContent = 'Fechar';
    closeBtn.onclick = closeModal;
    header.append(title, closeBtn);
    card.appendChild(header);

    if (opts.incomingBundle) {
      const info = document.createElement('div');
      info.className = 'notice notice-ok';
      info.textContent = `Foram encontrados ${opts.incomingBundle.presets.length} preset(s) no link/código. Como deseja importar?`;
      card.appendChild(info);

      for (const p of opts.incomingBundle.presets) {
        const row = document.createElement('div');
        row.className = 'preset-row';
        row.textContent = `${p.name} — ${p.contract.paper} ${p.contract.orientation} (${p.contract.sizing.mode})`;
        card.appendChild(row);
      }

      const actions = document.createElement('div');
      actions.className = 'row-2';
      const mergeBtn = document.createElement('button');
      mergeBtn.className = 'btn btn-primary';
      mergeBtn.textContent = 'Mesclar (preservar os meus)';
      mergeBtn.onclick = () => {
        opts.store.mergeImportedPresets(opts.incomingBundle!.presets);
        opts.onStoreChanged();
        closeModal();
      };
      const sessionBtn = document.createElement('button');
      sessionBtn.className = 'btn';
      sessionBtn.textContent = 'Aplicar só nesta sessão';
      sessionBtn.onclick = () => {
        opts.onApplyContract(opts.incomingBundle!.presets[0].contract);
        closeModal();
      };
      actions.append(mergeBtn, sessionBtn);
      card.appendChild(actions);
      return;
    }

    if (state.warning) {
      const w = document.createElement('div');
      w.className = 'notice notice-warn';
      w.textContent = state.warning;
      card.appendChild(w);
    }

    // Salvar preset atual
    const saveRow = document.createElement('div');
    saveRow.style.display = 'flex';
    saveRow.style.gap = '6px';
    const nameIn = document.createElement('input');
    nameIn.type = 'text';
    nameIn.maxLength = 80;
    nameIn.placeholder = 'Nome do novo preset...';
    const saveBtn = document.createElement('button');
    saveBtn.className = 'btn btn-primary';
    saveBtn.textContent = 'Salvar atual';
    saveBtn.onclick = () => {
      if (!nameIn.value.trim()) return;
      opts.store.saveUserPreset(nameIn.value, opts.activeContract);
      opts.onStoreChanged();
      render();
    };
    saveRow.append(nameIn, saveBtn);
    card.appendChild(saveRow);

    // Lista de presets
    const listTitle = document.createElement('div');
    listTitle.className = 'section-title';
    listTitle.textContent = 'Presets disponíveis';
    card.appendChild(listTitle);

    const makeRow = (p: PresetItem) => {
      const row = document.createElement('div');
      row.className = 'preset-row';
      const txt = document.createElement('span');
      txt.textContent = `${p.name}${p.builtIn ? ' (fábrica)' : ''}`;
      const btns = document.createElement('div');
      btns.style.display = 'flex';
      btns.style.gap = '4px';
      const apply = document.createElement('button');
      apply.className = 'btn btn-sm';
      apply.textContent = 'Aplicar';
      apply.onclick = () => {
        opts.onApplyContract(p.contract);
        closeModal();
      };
      btns.appendChild(apply);
      if (!p.builtIn) {
        const del = document.createElement('button');
        del.className = 'btn btn-sm btn-danger';
        del.textContent = 'Excluir';
        del.onclick = () => {
          opts.store.deleteUserPreset(p.id);
          opts.onStoreChanged();
          render();
        };
        btns.appendChild(del);
      }
      row.append(txt, btns);
      return row;
    };

    for (const p of state.presets) {
      card.appendChild(makeRow(p));
    }

    // Exportar via Link #p= / QR Code / Código FAT1:
    const expTitle = document.createElement('div');
    expTitle.className = 'section-title';
    expTitle.textContent = 'Levar para outro PC (Link #p=, QR Code ou Código)';
    card.appendChild(expTitle);

    const userPresets = opts.store.listUserPresets();
    const targetSel = document.createElement('select');

    if (userPresets.length > 0) {
      for (const p of userPresets) {
        const o = document.createElement('option');
        o.value = `id:${p.id}`;
        o.textContent = `Apenas: ${p.name}`;
        targetSel.appendChild(o);
      }
      if (userPresets.length > 1) {
        const optAll = document.createElement('option');
        optAll.value = 'all_user';
        optAll.textContent = `Todos os meus presets salvos (${userPresets.length})`;
        targetSel.appendChild(optAll);
      }
    } else {
      const optCurrent = document.createElement('option');
      optCurrent.value = 'current';
      optCurrent.textContent = 'Configuração atual (nenhum preset salvo ainda)';
      targetSel.appendChild(optCurrent);
    }

    if (!Array.from(targetSel.options).some((o) => o.value === exportTarget)) {
      exportTarget = targetSel.options[0]?.value ?? 'current';
    }
    targetSel.value = exportTarget;
    targetSel.onchange = () => {
      exportTarget = targetSel.value;
      render();
    };
    card.appendChild(targetSel);

    let toExport: Array<{ name: string; contract: ContractV1 }>;
    if (exportTarget === 'all_user' && userPresets.length > 0) {
      toExport = userPresets.map((p) => ({ name: p.name, contract: p.contract }));
    } else if (exportTarget.startsWith('id:')) {
      const id = exportTarget.slice(3);
      const found = userPresets.find((p) => p.id === id);
      toExport = found
        ? [{ name: found.name, contract: found.contract }]
        : [{ name: 'Configuração Atual', contract: opts.activeContract }];
    } else {
      toExport = [{ name: 'Configuração Atual', contract: opts.activeContract }];
    }

    let expOut;
    try {
      expOut = encodePortablePresets(toExport, window.location.href);
    } catch (err) {
      const warn = document.createElement('div');
      warn.className = 'notice notice-warn';
      warn.textContent =
        err instanceof Error
          ? `Não foi possível empacotar este conjunto (limite: 30 presets / 80 caracteres por nome): ${err.message}`
          : 'Não foi possível gerar link/QR para este conjunto.';
      card.appendChild(warn);
      return;
    }
    const sizeInfo = document.createElement('div');
    sizeInfo.style.fontSize = '11px';
    sizeInfo.style.color = '#94a3b8';
    sizeInfo.textContent = `Tamanho da URL: ${expOut.urlByteLength} bytes (limite QR: 1536 bytes).`;
    card.appendChild(sizeInfo);

    if (
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1'
    ) {
      const localHint = document.createElement('div');
      localHint.className = 'notice notice-warn';
      localHint.textContent =
        'Dica: você abriu via localhost. Para testar o QR Code no celular, abra o Fatiador pelo endereço Network (ex.: http://192.168.x.x:5173/) antes de gerar o QR.';
      card.appendChild(localHint);
    }

    const codeBox = document.createElement('textarea');
    codeBox.className = 'code-preview';
    codeBox.rows = 3;
    codeBox.readOnly = true;
    codeBox.value = expOut.shareCode;
    card.appendChild(codeBox);

    const copyRow = document.createElement('div');
    copyRow.className = 'row-2';
    const copyLinkBtn = document.createElement('button');
    copyLinkBtn.className = 'btn btn-sm';
    copyLinkBtn.textContent = 'Copiar Link (#p=...)';
    copyLinkBtn.onclick = () => {
      void navigator.clipboard?.writeText(expOut.shareUrl);
      copyLinkBtn.textContent = '✓ Link copiado!';
      setTimeout(() => {
        copyLinkBtn.textContent = 'Copiar Link (#p=...)';
      }, 1500);
    };
    const copyCodeBtn = document.createElement('button');
    copyCodeBtn.className = 'btn btn-sm';
    copyCodeBtn.textContent = 'Copiar Código (FAT1:)';
    copyCodeBtn.onclick = () => {
      void navigator.clipboard?.writeText(expOut.shareCode);
      copyCodeBtn.textContent = '✓ Código copiado!';
      setTimeout(() => {
        copyCodeBtn.textContent = 'Copiar Código (FAT1:)';
      }, 1500);
    };
    copyRow.append(copyLinkBtn, copyCodeBtn);
    card.appendChild(copyRow);

    const qrBox = document.createElement('div');
    qrBox.style.textAlign = 'center';
    if (expOut.qrAvailable) {
      void generateQrDataUrl(expOut).then((url) => {
        if (!url) return;
        const img = document.createElement('img');
        img.src = url;
        img.alt = 'QR Code dos presets';
        img.style.borderRadius = '8px';
        img.style.background = '#fff';
        qrBox.appendChild(img);
      });
    } else if (expOut.qrReason) {
      const wn = document.createElement('div');
      wn.className = 'notice notice-warn';
      wn.textContent = expOut.qrReason;
      qrBox.appendChild(wn);
    }
    card.appendChild(qrBox);

    // Importar manualmente via código/link colado
    const impTitle = document.createElement('div');
    impTitle.className = 'section-title';
    impTitle.textContent = 'Importar código ou link colado';
    const impIn = document.createElement('input');
    impIn.type = 'text';
    impIn.placeholder = 'Cole aqui FAT1:... ou o link #p=...';
    const impBtn = document.createElement('button');
    impBtn.className = 'btn btn-sm';
    impBtn.textContent = 'Validar e importar';
    const impErr = document.createElement('div');
    impErr.style.color = '#fca5a5';
    impErr.style.fontSize = '11px';
    impBtn.onclick = () => {
      try {
        const bundle = decodePortablePresets(impIn.value);
        activeClosePresetsModal?.();
        openPresetsModal({ ...opts, incomingBundle: bundle });
      } catch (err) {
        impErr.textContent = err instanceof Error ? err.message : 'Código inválido.';
      }
    };
    card.append(impTitle, impIn, impBtn, impErr);
  };

  render();
  document.body.appendChild(backdrop);
}
