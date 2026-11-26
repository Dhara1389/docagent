import { getChatModel, resolveLlmConfig } from './provider.js';

async function main(): Promise<void> {
  try {
    const config = resolveLlmConfig();
    console.log(`Provider: ${config.LLM_PROVIDER}`);
    console.log(`Model: ${config.LLM_MODEL}`);

    const model = getChatModel();
    const response = await model.invoke('Say "DocAgent test OK" in 5 words or less.');

    let replyText = '';
    if (typeof response.content === 'string') {
      replyText = response.content;
    } else if (Array.isArray(response.content)) {
      replyText = response.content
        .map((part) => {
          if (typeof part === 'string') return part;
          if (typeof part === 'object' && part !== null && 'text' in part) {
            return String(part.text ?? '');
          }
          return '';
        })
        .join('');
    } else {
      replyText = String(response.content ?? '');
    }

    console.log(`Reply: ${replyText.trim()}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error running LLM test: ${message}`);
    process.exit(1);
  }
}

void main();
