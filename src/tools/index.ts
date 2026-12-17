import { ToolRegistry } from './ToolRegistry';
import { hideLayerTool, showLayerTool } from './map/layerVisibility';
import { zoomToLayerTool } from './map/zoomToLayer';
import { bufferTool } from './spatial/buffer';
import { selectWithinDistanceTool } from './spatial/selectWithinDistance';
import { countFeaturesTool } from './statistics/countFeatures';

/** Phase 1 MVP tool set (6 tools). Further tools are added in Phase 4. */
export function createDefaultRegistry(): ToolRegistry {
  return new ToolRegistry()
    .register(showLayerTool)
    .register(hideLayerTool)
    .register(zoomToLayerTool)
    .register(countFeaturesTool)
    .register(bufferTool)
    .register(selectWithinDistanceTool);
}
