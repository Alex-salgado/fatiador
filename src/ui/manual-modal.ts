/** Modal offline com Guia Rápido e Manual Completo da interface web do Fatiador. */

let activeCloseManualModal: (() => void) | null = null;

export function openWebManualModal(): void {
  activeCloseManualModal?.();

  const backdrop = document.createElement('div');
  backdrop.id = 'fatiador-manual-modal';
  backdrop.className = 'modal-backdrop';

  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') closeModal();
  };
  const closeModal = (): void => {
    document.removeEventListener('keydown', onKeyDown);
    backdrop.remove();
    if (activeCloseManualModal === closeModal) {
      activeCloseManualModal = null;
    }
  };
  activeCloseManualModal = closeModal;
  document.addEventListener('keydown', onKeyDown);

  backdrop.onclick = (e) => {
    if (e.target === backdrop) closeModal();
  };

  const card = document.createElement('div');
  card.className = 'modal-card manual-modal-card';

  const header = document.createElement('div');
  header.style.display = 'flex';
  header.style.justifyContent = 'space-between';
  header.style.alignItems = 'center';
  header.style.gap = '8px';

  const title = document.createElement('h2');
  title.style.margin = '0';
  title.style.fontSize = '16px';
  title.textContent = '📖 Manual de Uso — Fatiador Web do Alex';

  const closeBtn = document.createElement('button');
  closeBtn.className = 'btn btn-sm';
  closeBtn.textContent = 'Fechar';
  closeBtn.onclick = closeModal;

  header.append(title, closeBtn);

  const body = document.createElement('div');
  body.className = 'manual-body';
  body.innerHTML = `
    <div class="notice notice-ok">
      <strong>Privacidade garantida:</strong> 100% executado no seu navegador. Suas imagens não são enviadas nem salvas na nuvem.
    </div>

    <h3>Parte 1 — Guia Rápido (em 4 passos)</h3>
    <ol>
      <li><strong>Envie sua imagem:</strong> o app já abre com um exemplo interativo pronto em grade <code>3×3</code> (9 folhas). Clique em <strong>Usar minha imagem</strong> ou arraste sua foto diretamente sobre a prévia (aceita JPEG, PNG ou WebP).</li>
      <li><strong>Escolha o tamanho:</strong> use um preset pronto (<em>Cartaz Porta</em>, <em>Painel Parede 150 cm</em>, <em>Pôster Rápido</em>), escolha a grade (<code>2×2</code> a <code>4×3</code>), informe uma medida física em <strong>cm</strong> ou defina o <strong>máximo de folhas</strong>.</li>
      <li><strong>Confira o preview ou compartilhe o resumo:</strong> verifique o selo de resolução (<em>Ótimo</em>, <em>Aceitável</em> ou <em>Pixelizado</em>), compare opcionalmente com <em>Pessoa (1,70 m)</em> ou <em>Criança (1,00 m)</em>, use <strong>Cortar / Redimensionar</strong> ou clique em <strong>📤 Compartilhar resumo</strong> para salvar uma imagem pronta para WhatsApp (<code>4:5</code>) ou Instagram Stories (<code>9:16</code>).</li>
      <li><strong>Gere e imprima:</strong> clique em <strong>Gerar PDF</strong> (ou <strong>Exportar Lote</strong>) e, na janela de impressão, selecione sempre <strong>"Tamanho real (100%)"</strong>.</li>
    </ol>

    <hr />

    <h3>Parte 2 — Manual Completo</h3>

    <h4>1. Papel, Orientação e Dimensionamento</h4>
    <ul>
      <li><strong>Papel e Orientação:</strong> suporta <code>A4</code> e <code>A3</code> em <em>Retrato</em> (em pé) ou <em>Paisagem</em> (deitado).</li>
      <li><strong>Grade (Colunas × Linhas):</strong> atalhos rápidos (<code>2×2</code>, <code>3×2</code>, <code>3×3</code>, <code>4×3</code>) ou valores livres de <code>1</code> a <code>20</code>.</li>
      <li><strong>Dimensão física (cm):</strong> preserva sempre a proporção original sem distorcer, ancorando pelo <em>Maior lado</em> ou pela <em>Largura</em> (<code>10</code> a <code>600 cm</code>).</li>
      <li><strong>Máximo de folhas:</strong> calcula automaticamente a maior área possível sem ultrapassar o teto escolhido (<code>1</code> a <code>100</code> folhas).</li>
    </ul>

    <h4>2. Sobreposição, Margens e Marcas de Montagem</h4>
    <ul>
      <li><strong>Margem de impressora (5 mm):</strong> reservada automaticamente nas bordas externas para evitar cortes em impressoras escolares que não imprimem sem borda.</li>
      <li><strong>Sobreposição (1 mm a 15 mm):</strong> área extra nas emendas internas para passar cola e alinhar as folhas com precisão.</li>
      <li><strong>Marcas (+), Linhas guia e Numeração:</strong> a opção <strong>Numeração</strong> vem <strong>desmarcada por padrão</strong> para não imprimir números sobre a arte. Se desejar, marque-a para imprimir coordenadas fixas (<code>L2C1 • 3/4</code> no modo simples ou <code>L2C1 • P1-3/4</code> no lote).</li>
    </ul>

    <h4>3. Compartilhar Resumo, Corte e Escala Humana</h4>
    <ul>
      <li><strong>📤 Compartilhar resumo:</strong> gera 100% no navegador um PNG limpo para <strong>WhatsApp (4:5)</strong> ou <strong>Instagram Stories (9:16)</strong> com medidas físicas, nº de folhas, selo de qualidade, escala opcional, endereço do site e QR Code discreto.</li>
      <li>Clique em <strong>Cortar / Redimensionar</strong> acima da prévia para arrastar qualquer borda ou canto (8 alças, com suporte a toque) ou mover o retângulo de corte. Clique em <strong>Concluir corte</strong> (ou <strong>Resetar corte</strong> para desfazer).</li>
      <li>Use o seletor de escala para comparar o painel lado a lado com <em>Pessoa (1,70 m)</em> ou <em>Criança (1,00 m)</em>.</li>
    </ul>

    <h4>4. Modo Econômico &amp; Ajustes de Imagem</h4>
    <ul>
      <li><strong>Enquadramento:</strong> <em>Encaixar</em> mantém a imagem inteira sem cortar; <em>Preencher</em> ocupa toda a grade sem sobras brancas.</li>
      <li><strong>P&amp;B (economia), Brilho e Contraste:</strong> ajustes rápidos direto no navegador para economizar tinta colorida ou melhorar fotos escuras.</li>
      <li><strong>Pular folhas em branco:</strong> detecta folhas vazias para economizar papel. Se quiser imprimir uma folha pulada, clique sobre o número destacado em âmbar no preview para restaurá-la.</li>
      <li><strong>Auto-trim bordas e Nitidez:</strong> disponíveis no <strong>Modo Lote / Avançado</strong> para manter o Modo Simples enxuto.</li>
    </ul>

    <h4>5. Modo Lote / Avançado e Presets Portáteis</h4>
    <ul>
      <li>Suba várias imagens de uma vez (típico de 3 a 15 imagens; acima de 20 o app exibe aviso de memória) e reordene arrastando pelo ícone <code>⋮⋮</code>.</li>
      <li><strong>Ajuste individual:</strong> alterar configurações ou cortar uma imagem específica marca ela como <strong>Personalizada</strong>. Clique em <strong>Voltar ao padrão</strong> para restaurar a configuração do lote.</li>
      <li><strong>Exportação dupla:</strong> escolha entre <strong>PDF único com tudo</strong> (divide automaticamente acima de 80 MB ou 40 páginas sem reduzir DPI) ou <strong>Um PDF por imagem</strong>.</li>
      <li><strong>Presets &amp; Gerenciar / QR:</strong> presets salvos ficam disponíveis em 1 clique no Modo Simples. No <strong>Modo Lote / Avançado</strong>, clique em <strong>Gerenciar / QR</strong> para salvar, excluir ou levar presets para outro PC via <strong>QR Code</strong>, <strong>Link (#p=...)</strong> ou <strong>Código (FAT1:)</strong>.</li>
    </ul>
  `;

  card.append(header, body);
  backdrop.appendChild(card);
  document.body.appendChild(backdrop);
}
