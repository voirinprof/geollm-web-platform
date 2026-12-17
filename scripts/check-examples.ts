/** Checks UI example instructions against a model (Node, CPU): each must yield a valid command. */
import { InstructionInterpreter } from '../src/assistant/InstructionInterpreter';
import { CommandExecutor } from '../src/commands/CommandExecutor';
import { DirectTransformersProvider } from '../src/llm/DirectTransformersProvider';
import { findModel } from '../src/llm/models';
import { PromptBuilder } from '../src/llm/PromptBuilder';
import { createDefaultRegistry } from '../src/tools';
import { buildNodeContext } from './nodeContext';

const id = process.env.MODEL ?? 'qwen2.5-0.5b';
const instructions = process.argv.slice(2);
const { store, map, contextBuilder } = buildNodeContext();
const registry = createDefaultRegistry();
const executor = new CommandExecutor(registry, { store, map });
const provider = new DirectTransformersProvider({ cacheDir: '.cache/models' });
await provider.load({ model: findModel(id)!, device: 'cpu' });
const interpreter = new InstructionInterpreter(provider, new PromptBuilder(registry), contextBuilder, executor);
for (const text of instructions) {
  const r = await interpreter.interpret(text);
  const ok = r.report?.status === 'validated';
  console.log(`${ok ? 'OK ' : 'BAD'} ${text} → ${ok ? JSON.stringify(r.report!.command) : r.generation?.text}`);
}
await provider.dispose();
