import 'ol/ol.css';
import './ui/styles.css';
import { evaluateItem, summarize, type CorpusItem } from './benchmark/evaluate';
import { CommandExecutor } from './commands/CommandExecutor';
import { DEMO_LAYERS, loadDemoLayer } from './data/demoLayers';
import { LayerManager } from './map/LayerManager';
import { LayerStore } from './map/LayerStore';
import { MapContextBuilder } from './map/MapContextBuilder';
import { MapManager } from './map/MapManager';
import { createDefaultRegistry } from './tools';
import { PromptBuilder } from './llm/PromptBuilder';
import { CommandConsole } from './ui/CommandConsole';
import { ModelPanel } from './ui/ModelPanel';
import { attachFeatureInfo } from './ui/FeatureInfo';
import { LayerPanel } from './ui/LayerPanel';
import { getLang, onLangChange, setLang, t, translateDom } from './ui/i18n';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

async function bootstrap(): Promise<void> {
  setLang(getLang());
  const store = new LayerStore();
  const mapManager = new MapManager($('#map'), $('#coords'));
  const layerManager = new LayerManager(mapManager.map, store);
  const registry = createDefaultRegistry();
  const executor = new CommandExecutor(registry, { store, map: mapManager });
  const contextBuilder = new MapContextBuilder(store, mapManager);

  new LayerPanel($('#layer-panel'), store, mapManager);
  const params = new URLSearchParams(location.search);
  // ?llm=mock selects the deterministic mock provider (tests, offline demos); ?model=<id> preselects a model.
  const initialModelId = params.get('llm') === 'mock' ? 'mock' : params.get('model') ?? undefined;
  const modelPanelHost = document.createElement('div');
  $('#assistant-panel').append(modelPanelHost);
  const jsonConsole = new CommandConsole($('#assistant-panel'), executor, registry, contextBuilder);
  const modelPanel = new ModelPanel(modelPanelHost, {
    executor,
    prompts: new PromptBuilder(registry),
    context: contextBuilder,
    onUseCommand: (json) => jsonConsole.setInput(json),
    initialModelId,
  });
  attachFeatureInfo(mapManager.map, layerManager, store, $('#feature-info'));

  const langBtn = $<HTMLButtonElement>('#lang-toggle');
  const refreshLang = () => {
    langBtn.textContent = getLang() === 'fr' ? 'EN' : 'FR';
    document.title = t('app.title');
    translateDom();
  };
  langBtn.addEventListener('click', () => setLang(getLang() === 'fr' ? 'en' : 'fr'));
  onLangChange(refreshLang);
  refreshLang();

  // Load demo layers (in order, so the list is stable); failures are reported, not fatal.
  const status = $('#layer-status');
  status.textContent = t('layers.loading');
  const errors: string[] = [];
  for (const spec of DEMO_LAYERS) {
    try {
      store.add(await loadDemoLayer(spec));
    } catch (err) {
      errors.push(t('layers.load_error', { layer: spec.id, detail: (err as Error).message }));
    }
  }
  status.textContent = errors.join('\n');
  status.hidden = errors.length === 0;
  document.body.dataset.ready = 'true';

  // Exposed for debugging and end-to-end tests only (no code evaluation involved).
  // runCorpus evaluates the loaded model on a corpus in the browser (same code as the Node script).
  const runCorpus = async (items: CorpusItem[]) => {
    const session = modelPanel.session;
    if (!session) throw new Error('Load a model first');
    const results = [];
    for (const item of items) results.push(await evaluateItem(item, session.interpreter, executor.validator, registry));
    return { model: session.model, load: session.load, summary: summarize(results), results };
  };
  (window as unknown as { geollm: unknown }).geollm = { store, registry, executor, contextBuilder, runCorpus };
}

void bootstrap();
