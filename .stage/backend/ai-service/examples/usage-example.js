/**
 * AIService 示例调用
 *
 * 运行方式（在项目 backend 目录下）：
 *   node ai-service/examples/usage-example.js
 *
 * 需要配置环境变量或 application.yml 中的 API Key 才能实际调用远程 API。
 * 未配置时仍会演示统一 Result 结构与错误处理。
 */

const path = require('path');

// 确保从 backend 目录加载
process.chdir(path.join(__dirname, '..', '..'));

const aiService = require('../index');

async function demoNotConfigured() {
  console.log('\n=== 1. 配置状态 ===');
  console.log(JSON.stringify(aiService.getStatus(), null, 2));
}

async function demoChatJson() {
  console.log('\n=== 2. chatJson 示例（匹配分析场景） ===');
  const result = await aiService.chatJson({
    scene: 'match-analysis-demo',
    system: '你是婚恋匹配分析助手。只输出严格 JSON，不要 Markdown。',
    user: JSON.stringify({
      task: '分析两位会员的价值观契合度',
      memberA: { age: 28, city: '北京', values: '重视家庭、稳定' },
      memberB: { age: 27, city: '北京', values: '重视事业、独立' },
      outputSchema: {
        score: '0-100',
        summary: 'string',
        risks: ['string'],
      },
    }),
    temperature: 0.2,
    metadata: { demo: true, version: '1.0' },
  });

  console.log('Result.ok:', result.ok);
  console.log('Result.code:', result.code);
  console.log('Result.meta:', result.meta);
  console.log('Result.usage:', result.usage);
  if (result.ok) {
    console.log('Result.data.json:', result.data.json);
  } else {
    console.log('Result.error:', result.error);
  }
}

async function demoGenerate() {
  console.log('\n=== 3. generate 示例（AI 推荐理由预留场景） ===');
  const result = await aiService.generate({
    scene: 'recommendation-copy',
    system: '你是红娘助手，输出简洁中文。',
    prompt: '为一对匹配度 85 分的会员写一句推荐理由，30字以内。',
    jsonMode: false,
  });
  console.log('Result.ok:', result.ok);
  if (result.ok) {
    console.log('Content:', result.data.content);
  } else {
    console.log('Error:', result.error?.message);
  }
}

async function demoChat() {
  console.log('\n=== 4. chat 多轮对话示例 ===');
  const result = await aiService.chat({
    scene: 'multi-turn-demo',
    system: '你是友好的婚恋顾问。',
    messages: [
      { role: 'user', content: '你好，我想了解什么样的择偶标准比较合理？' },
    ],
    jsonMode: false,
  });
  console.log('Result.ok:', result.ok);
  if (result.ok) {
    console.log('Assistant:', result.data.content.slice(0, 200));
  }
}

async function demoReservedApis() {
  console.log('\n=== 5. 预留接口 embedding / image ===');
  const emb = await aiService.embedding({
    scene: 'memory-demo',
    input: '这是一段用于长期记忆向量化的用户自述',
  });
  console.log('embedding ok:', emb.ok, emb.error?.code || emb.code);

  const img = await aiService.image({
    scene: 'avatar-demo',
    prompt: 'minimal avatar icon',
  });
  console.log('image ok:', img.ok, img.error?.code || img.code);
}

async function demoStats() {
  console.log('\n=== 6. Token 统计 ===');
  console.log(JSON.stringify(aiService.getStats(), null, 2));
}

async function main() {
  console.log('AIService 示例 — Provider:', aiService.getConfig().provider);
  await demoNotConfigured();
  await demoChatJson();
  await demoGenerate();
  await demoChat();
  await demoReservedApis();
  await demoStats();
  console.log('\n示例运行完毕。');
}

main().catch((err) => {
  console.error('示例运行异常:', err);
  process.exit(1);
});
