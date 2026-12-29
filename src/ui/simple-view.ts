import type { ContractPatch, ContractV1 } from '../contract/schema';
import { BUILT_IN_PRESETS, type PresetItem } from '../contract/presets';
import { GRID_PRESETS } from '../engine/slicer';

export type BatchEditScope = 'batch' | 'selected';

export interface SimpleControlsCallbacks {
  onPatch: (patch: ContractPatch) => void;
  onApplyPreset: (contract: ContractV1) => void;
  onOpenPresetsModal: () => void;
  onFileSelected: (files: FileList) => void;
  onExportSingle: () => void;
  onExtrasToggle: (open: boolean) => void;
  onBatchEditScopeChange: (scope: BatchEditScope) => void;
  onLoadSample: () => void;
}

export function renderControlsSidebar(
  sidebar: HTMLElement,
  contract: ContractV1,
  allPresets: PresetItem[],
  lastUsed: ContractV1 | null,
  hasImage: boolean,
  isSampleActive: boolean,
  isBatchMode: boolean,
  isExporting: boolean,
  extrasOpen: boolean,
  batchEditScope: BatchEditScope,
  callbacks: SimpleControlsCallbacks,
): void {
  sidebar.innerHTML = '';

  // Upload com CTA destacado no Modo Simples
  const uploadSec = document.createElement('div');
  const uploadHeader = document.createElement('div');
  uploadHeader.style.display = 'flex';
  uploadHeader.style.justifyContent = 'space-between';
  uploadHeader.style.alignItems = 'center';
  uploadHeader.style.marginBottom = '6px';

  const uploadLabel = document.createElement('div');
  uploadLabel.className = 'section-title';
  uploadLabel.style.margin = '0';
  uploadLabel.textContent = isBatchMode ? 'Imagens do Lote' : 'Sua Imagem';
  uploadHeader.appendChild(uploadLabel);

  if (!isBatchMode && !isSampleActive) {
    const sampleBtn = document.createElement('button');
    sampleBtn.className = 'btn btn-sm';
    sampleBtn.type = 'button';
    sampleBtn.textContent = 'Ver exemplo';
    sampleBtn.onclick = callbacks.onLoadSample;
    uploadHeader.appendChild(sampleBtn);
  }

  const fileInput = document.createElement('input');
  fileInput.type = 'file';
  fileInput.accept = 'image/jpeg,image/png,image/webp';
  fileInput.multiple = isBatchMode;
  fileInput.disabled = isExporting;
  fileInput.onchange = () => {
    if (isExporting) return;
    if (fileInput.files && fileInput.files.length > 0) {
      callbacks.onFileSelected(fileInput.files);
      fileInput.value = '';
    }
  };

  if (isBatchMode) {
    uploadSec.append(uploadHeader, fileInput);
  } else {
    fileInput.className = 'sr-only-file-input';
    fileInput.id = 'fatiador-simple-file-input';
    const ctaLabel = document.createElement('label');
    ctaLabel.className = `btn btn-primary upload-cta-btn${isExporting ? ' is-disabled' : ''}`;
    ctaLabel.htmlFor = fileInput.id;
    ctaLabel.textContent = isSampleActive ? 'Usar minha imagem' : 'Trocar imagem';

    const dropHint = document.createElement('div');
    dropHint.className = 'upload-drop-hint';
    dropHint.textContent = 'ou arraste e solte sobre a prévia (JPEG, PNG, WebP)';

    uploadSec.append(uploadHeader, fileInput, ctaLabel, dropHint);
  }
  sidebar.appendChild(uploadSec);

  if (isBatchMode && hasImage) {
    const scopeField = document.createElement('div');
    scopeField.className = 'field';
    scopeField.innerHTML = '<label>Aplicar edições em</label>';
    const scopeSel = document.createElement('select');
    scopeSel.innerHTML =
      '<option value="batch">Contrato do Lote (todas sem override)</option>' +
      '<option value="selected">Só na imagem selecionada (Personalizada)</option>';
    scopeSel.value = batchEditScope;
    scopeSel.onchange = () =>
      callbacks.onBatchEditScopeChange(scopeSel.value as BatchEditScope);
    scopeField.appendChild(scopeSel);
    sidebar.appendChild(scopeField);
  }

  // Presets rápidos (1 clique)
  const presetSec = document.createElement('div');
  const presetHeader = document.createElement('div');
  presetHeader.style.display = 'flex';
  presetHeader.style.justifyContent = 'space-between';
  presetHeader.style.alignItems = 'center';
  const presetTitle = document.createElement('div');
  presetTitle.className = 'section-title';
  presetTitle.style.margin = '0';
  presetTitle.textContent = 'Presets';
  presetHeader.appendChild(presetTitle);
  if (isBatchMode) {
    const manageBtn = document.createElement('button');
    manageBtn.className = 'btn btn-sm';
    manageBtn.textContent = 'Gerenciar / QR';
    manageBtn.onclick = callbacks.onOpenPresetsModal;
    presetHeader.appendChild(manageBtn);
  }

  const presetRow = document.createElement('div');
  presetRow.style.display = 'flex';
  presetRow.style.flexWrap = 'wrap';
  presetRow.style.gap = '4px';
  presetRow.style.marginTop = '5px';

  for (const p of BUILT_IN_PRESETS) {
    const btn = document.createElement('button');
    btn.className = 'btn btn-sm';
    btn.textContent = p.name;
    btn.onclick = () => callbacks.onApplyPreset(p.contract);
    presetRow.appendChild(btn);
  }
  if (lastUsed) {
    const lastBtn = document.createElement('button');
    lastBtn.className = 'btn btn-sm';
    lastBtn.textContent = 'Última usada';
    lastBtn.onclick = () => callbacks.onApplyPreset(lastUsed);
    presetRow.appendChild(lastBtn);
  }
  const userPresets = allPresets.filter((p) => !p.builtIn);
  if (userPresets.length > 0) {
    if (isBatchMode) {
      const more = document.createElement('button');
      more.className = 'btn btn-sm';
      more.textContent = `+${userPresets.length} salvo(s)`;
      more.onclick = callbacks.onOpenPresetsModal;
      presetRow.appendChild(more);
    } else {
      // Modo Simples: presets salvos em 1 clique sem abrir o modal de QR/Portabilidade
      for (const up of userPresets) {
        const upBtn = document.createElement('button');
        upBtn.className = 'btn btn-sm';
        upBtn.textContent = up.name;
        upBtn.onclick = () => callbacks.onApplyPreset(up.contract);
        presetRow.appendChild(upBtn);
      }
    }
  }
  presetSec.append(presetHeader, presetRow);
  sidebar.appendChild(presetSec);

  // Papel & Orientação lado a lado (paridade v2.0 compacto)
  const poRow = document.createElement('div');
  poRow.className = 'row-2';

  const paperField = document.createElement('div');
  paperField.className = 'field';
  paperField.innerHTML = '<label>Papel</label>';
  const paperSel = document.createElement('select');
  paperSel.innerHTML = '<option value="A4">A4</option><option value="A3">A3</option>';
  paperSel.value = contract.paper;
  paperSel.onchange = () => callbacks.onPatch({ paper: paperSel.value as 'A4' | 'A3' });
  paperField.appendChild(paperSel);

  const oriField = document.createElement('div');
  oriField.className = 'field';
  oriField.innerHTML = '<label>Orientação</label>';
  const oriSel = document.createElement('select');
  oriSel.innerHTML = '<option value="portrait">Retrato</option><option value="landscape">Paisagem</option>';
  oriSel.value = contract.orientation;
  oriSel.onchange = () =>
    callbacks.onPatch({ orientation: oriSel.value as 'portrait' | 'landscape' });
  oriField.appendChild(oriSel);

  poRow.append(paperField, oriField);
  sidebar.appendChild(poRow);

  // Modo de dimensionamento
  const modeField = document.createElement('div');
  modeField.className = 'field';
  modeField.innerHTML = '<label>Tamanho</label>';
  const modeSel = document.createElement('select');
  modeSel.innerHTML =
    '<option value="grid">Grade (Colunas × Linhas)</option>' +
    '<option value="physical_cm">Dimensão física (cm)</option>' +
    '<option value="max_sheets">Máximo de folhas</option>';
  modeSel.value = contract.sizing.mode;
  modeSel.onchange = () => {
    const mode = modeSel.value as 'grid' | 'physical_cm' | 'max_sheets';
    if (mode === 'grid') {
      callbacks.onPatch({ sizing: { mode: 'grid', grid_cols: 2, grid_rows: 2 } });
    } else if (mode === 'physical_cm') {
      callbacks.onPatch({ sizing: { mode: 'physical_cm', anchor: contract.sizing.anchor, value_cm: 150 } });
    } else {
      callbacks.onPatch({ sizing: { mode: 'max_sheets', max_sheets: 6 } });
    }
  };
  modeField.appendChild(modeSel);
  sidebar.appendChild(modeField);

  if (contract.sizing.mode === 'grid') {
    const chips = document.createElement('div');
    chips.className = 'grid-chips';
    for (const gp of GRID_PRESETS) {
      const b = document.createElement('button');
      b.className = 'btn btn-sm';
      if (contract.sizing.grid_cols === gp.cols && contract.sizing.grid_rows === gp.rows) {
        b.classList.add('btn-active');
      }
      b.textContent = gp.label;
      b.onclick = () =>
        callbacks.onPatch({ sizing: { mode: 'grid', grid_cols: gp.cols, grid_rows: gp.rows } });
      chips.appendChild(b);
    }
    sidebar.appendChild(chips);

    const cr = document.createElement('div');
    cr.className = 'row-2';
    cr.innerHTML = '<div class="field"><label>Colunas</label></div><div class="field"><label>Linhas</label></div>';
    const colsIn = document.createElement('input');
    colsIn.type = 'number';
    colsIn.min = '1';
    colsIn.max = '20';
    colsIn.value = String(contract.sizing.grid_cols ?? 2);
    colsIn.onchange = () => {
      const v = Number(colsIn.value);
      if (Number.isInteger(v) && v >= 1 && v <= 20) {
        callbacks.onPatch({ sizing: { grid_cols: v } });
      }
    };
    const rowsIn = document.createElement('input');
    rowsIn.type = 'number';
    rowsIn.min = '1';
    rowsIn.max = '20';
    rowsIn.value = String(contract.sizing.grid_rows ?? 2);
    rowsIn.onchange = () => {
      const v = Number(rowsIn.value);
      if (Number.isInteger(v) && v >= 1 && v <= 20) {
        callbacks.onPatch({ sizing: { grid_rows: v } });
      }
    };
    cr.children[0].appendChild(colsIn);
    cr.children[1].appendChild(rowsIn);
    sidebar.appendChild(cr);
  } else if (contract.sizing.mode === 'physical_cm') {
    const pr = document.createElement('div');
    pr.className = 'row-2';
    const valF = document.createElement('div');
    valF.className = 'field';
    valF.innerHTML = '<label>Medida (cm)</label>';
    const valIn = document.createElement('input');
    valIn.type = 'number';
    valIn.min = '10';
    valIn.max = '600';
    valIn.value = String(contract.sizing.value_cm ?? 150);
    valIn.onchange = () => {
      const v = Number(valIn.value);
      if (Number.isFinite(v) && v >= 10 && v <= 600) {
        callbacks.onPatch({ sizing: { value_cm: v } });
      }
    };
    valF.appendChild(valIn);

    const ancF = document.createElement('div');
    ancF.className = 'field';
    ancF.innerHTML = '<label>Referência</label>';
    const ancSel = document.createElement('select');
    ancSel.innerHTML = '<option value="max_side">Maior lado</option><option value="width">Largura</option>';
    ancSel.value = contract.sizing.anchor;
    ancSel.onchange = () =>
      callbacks.onPatch({ sizing: { anchor: ancSel.value as 'max_side' | 'width' } });
    ancF.appendChild(ancSel);

    pr.append(valF, ancF);
    sidebar.appendChild(pr);
  } else {
    const msF = document.createElement('div');
    msF.className = 'field';
    msF.innerHTML = '<label>Teto máximo de folhas (1–100)</label>';
    const msIn = document.createElement('input');
    msIn.type = 'number';
    msIn.min = '1';
    msIn.max = '100';
    msIn.value = String(contract.sizing.max_sheets ?? 6);
    msIn.onchange = () => {
      const v = Number(msIn.value);
      if (Number.isInteger(v) && v >= 1 && v <= 100) {
        callbacks.onPatch({ sizing: { max_sheets: v } });
      }
    };
    msF.appendChild(msIn);
    sidebar.appendChild(msF);
  }

  // Sobreposição (overlap 1–15 mm)
  const ovF = document.createElement('div');
  ovF.className = 'field';
  ovF.innerHTML = `<label>Sobreposição (colagem): <strong>${contract.overlap_mm} mm</strong> (+ 5 mm margem)</label>`;
  const ovRange = document.createElement('input');
  ovRange.type = 'range';
  ovRange.min = '1';
  ovRange.max = '15';
  ovRange.step = '1';
  ovRange.value = String(contract.overlap_mm);
  ovRange.oninput = () => callbacks.onPatch({ overlap_mm: Number(ovRange.value) });
  ovF.appendChild(ovRange);
  sidebar.appendChild(ovF);

  // Marcas e guias
  const marksDiv = document.createElement('div');
  marksDiv.className = 'checks-inline';
  const makeCheck = (text: string, checked: boolean, onChange: (val: boolean) => void) => {
    const l = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = checked;
    cb.onchange = () => onChange(cb.checked);
    l.append(cb, document.createTextNode(text));
    return l;
  };
  marksDiv.append(
    makeCheck('Marcas (+)', contract.marks.crop_marks, (v) => callbacks.onPatch({ marks: { crop_marks: v } })),
    makeCheck('Linhas guia', contract.marks.guide_lines, (v) => callbacks.onPatch({ marks: { guide_lines: v } })),
    makeCheck('Numeração', contract.marks.page_numbers, (v) => callbacks.onPatch({ marks: { page_numbers: v } })),
  );
  sidebar.appendChild(marksDiv);

  // Extras recolhíveis (mantém estado aberto/fechado entre re-renders)
  const details = document.createElement('details');
  details.className = 'extras';
  details.open = extrasOpen;
  details.addEventListener('toggle', () => {
    if (details.isConnected) {
      callbacks.onExtrasToggle(details.open);
    }
  });
  const summary = document.createElement('summary');
  summary.textContent = 'Modo econômico & ajustes de imagem';
  const body = document.createElement('div');
  body.className = 'extras-body';

  const fitF = document.createElement('div');
  fitF.className = 'field';
  fitF.innerHTML = '<label>Enquadramento (sem distorção)</label>';
  const fitSel = document.createElement('select');
  fitSel.innerHTML = '<option value="contain">Encaixar (não corta)</option><option value="cover">Preencher (corta excesso)</option>';
  fitSel.value = contract.fit_mode;
  fitSel.onchange = () => callbacks.onPatch({ fit_mode: fitSel.value as 'contain' | 'cover' });
  fitF.appendChild(fitSel);

  const extraChecks = document.createElement('div');
  extraChecks.className = 'checks-inline';
  extraChecks.append(
    makeCheck('P&B (economia)', contract.image_adjust.grayscale, (v) =>
      callbacks.onPatch({ image_adjust: { grayscale: v } }),
    ),
  );
  if (isBatchMode) {
    extraChecks.append(
      makeCheck('Auto-trim bordas', contract.auto_trim, (v) => callbacks.onPatch({ auto_trim: v })),
    );
  }
  extraChecks.append(
    makeCheck('Pular folhas em branco', contract.skip_blank_pages, (v) =>
      callbacks.onPatch({ skip_blank_pages: v }),
    ),
  );

  const briF = document.createElement('div');
  briF.className = 'field';
  briF.innerHTML = `<label>Brilho: ${contract.image_adjust.brightness}</label>`;
  const briIn = document.createElement('input');
  briIn.type = 'range';
  briIn.min = '-100';
  briIn.max = '100';
  briIn.value = String(contract.image_adjust.brightness);
  briIn.oninput = () => callbacks.onPatch({ image_adjust: { brightness: Number(briIn.value) } });
  briF.appendChild(briIn);

  const conF = document.createElement('div');
  conF.className = 'field';
  conF.innerHTML = `<label>Contraste: ${contract.image_adjust.contrast}</label>`;
  const conIn = document.createElement('input');
  conIn.type = 'range';
  conIn.min = '-100';
  conIn.max = '100';
  conIn.value = String(contract.image_adjust.contrast);
  conIn.oninput = () => callbacks.onPatch({ image_adjust: { contrast: Number(conIn.value) } });
  conF.appendChild(conIn);

  body.append(fitF, extraChecks, briF, conF);

  if (isBatchMode) {
    const shaF = document.createElement('div');
    shaF.className = 'field';
    shaF.innerHTML = `<label>Nitidez: ${contract.image_adjust.sharpness}</label>`;
    const shaIn = document.createElement('input');
    shaIn.type = 'range';
    shaIn.min = '0';
    shaIn.max = '100';
    shaIn.value = String(contract.image_adjust.sharpness);
    shaIn.oninput = () => callbacks.onPatch({ image_adjust: { sharpness: Number(shaIn.value) } });
    shaF.appendChild(shaIn);
    body.appendChild(shaF);
  } else if (contract.auto_trim || contract.image_adjust.sharpness > 0) {
    const activeFlags: string[] = [];
    if (contract.auto_trim) activeFlags.push('Auto-trim');
    if (contract.image_adjust.sharpness > 0) {
      activeFlags.push(`Nitidez ${contract.image_adjust.sharpness}`);
    }
    const advNote = document.createElement('div');
    advNote.className = 'notice notice-warn';
    advNote.style.display = 'flex';
    advNote.style.flexDirection = 'column';
    advNote.style.gap = '6px';
    const advTxt = document.createElement('span');
    advTxt.textContent = `Ajustes avançados ativos: ${activeFlags.join(' • ')}.`;
    const clearAdvBtn = document.createElement('button');
    clearAdvBtn.type = 'button';
    clearAdvBtn.className = 'btn btn-sm';
    clearAdvBtn.textContent = 'Desativar ajustes avançados';
    clearAdvBtn.onclick = () =>
      callbacks.onPatch({ auto_trim: false, image_adjust: { sharpness: 0 } });
    advNote.append(advTxt, clearAdvBtn);
    body.appendChild(advNote);
  }
  details.append(summary, body);
  sidebar.appendChild(details);

  // Aviso de impressão em Tamanho real (100%)
  const printTip = document.createElement('div');
  printTip.className = 'notice';
  printTip.innerHTML = 'Ao imprimir, selecione <strong>"Tamanho real (100%)"</strong> para manter a escala física exata.';
  sidebar.appendChild(printTip);

  if (!isBatchMode) {
    const exportBtn = document.createElement('button');
    exportBtn.className = 'btn btn-primary';
    exportBtn.textContent = isExporting ? 'Exportando...' : 'Gerar PDF';
    exportBtn.disabled = !hasImage || isExporting;
    exportBtn.onclick = callbacks.onExportSingle;
    sidebar.appendChild(exportBtn);
  }
}
