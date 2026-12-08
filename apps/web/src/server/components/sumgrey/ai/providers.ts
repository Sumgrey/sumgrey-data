import crypto from 'crypto';

import {SumgreyError} from '../common';

// One conversation format for the three providers. Calls are plain REST requests (no SDKs), so
// any OpenAI-compatible server (Ollama, vLLM, Mistral, OpenRouter...) also works through baseUrl.

export type AiProvider = 'openai' | 'anthropic' | 'gemini';

export type AiToolCall = {
    id: string;
    name: string;
    args: Record<string, unknown>;
};

export type AiMessage =
    | {role: 'user'; content: string}
    | {
          role: 'assistant';
          content: string;
          toolCalls?: AiToolCall[];
          // the provider's own message, sent back as is (keeps reasoning signatures)
          raw?: {provider: AiProvider; data: unknown};
      }
    | {role: 'tool'; toolCallId: string; name: string; content: string};

export type AiToolDefinition = {
    name: string;
    description: string;
    // JSON schema subset accepted by the three providers: type, description, properties,
    // required, items, enum
    inputSchema: Record<string, unknown>;
};

export type AiConfig = {
    provider: AiProvider;
    model: string;
    apiKey: string;
    baseUrl?: string | null;
};

export type AiCompletion = {
    content: string;
    toolCalls: AiToolCall[];
    raw: {provider: AiProvider; data: unknown};
};

type CompleteArgs = {
    config: AiConfig;
    system: string;
    messages: AiMessage[];
    tools: AiToolDefinition[];
    signal?: AbortSignal;
};

const REQUEST_TIMEOUT_MS = 180000;

export const DEFAULT_MODELS: Record<AiProvider, string> = {
    openai: 'gpt-5-mini',
    anthropic: 'claude-sonnet-5-5',
    gemini: 'gemini-flash-latest',
};

function getSignal(signal?: AbortSignal) {
    const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);

    return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

function trimSlash(url: string) {
    return url.replace(/\/+$/, '');
}

async function postJson(
    provider: AiProvider,
    url: string,
    headers: Record<string, string>,
    body: unknown,
    signal?: AbortSignal,
) {
    let response: globalThis.Response;

    try {
        response = await fetch(url, {
            method: 'POST',
            headers: {'content-type': 'application/json', ...headers},
            body: JSON.stringify(body),
            signal: getSignal(signal),
        });
    } catch (error) {
        if ((error as Error)?.name === 'AbortError' && signal?.aborted) {
            throw new SumgreyError(499, 'AI_ABORTED', 'Cancelled');
        }
        throw new SumgreyError(
            502,
            'AI_UNREACHABLE',
            `Could not reach the ${provider} API: ${(error as Error).message}`,
        );
    }

    const text = await response.text();
    let data: unknown = null;

    try {
        data = text ? JSON.parse(text) : null;
    } catch {
        data = null;
    }

    if (!response.ok) {
        const message =
            (data as {error?: {message?: string}} | null)?.error?.message ||
            (Array.isArray(data) && (data[0] as {error?: {message?: string}})?.error?.message) ||
            text.slice(0, 500) ||
            response.statusText;

        throw new SumgreyError(
            response.status === 401 || response.status === 403 ? 400 : 502,
            'AI_PROVIDER_ERROR',
            `${provider} (${response.status}): ${message}`,
        );
    }

    return data;
}

function parseArgs(value: unknown): Record<string, unknown> {
    if (value && typeof value === 'object') {
        return value as Record<string, unknown>;
    }

    if (typeof value === 'string' && value.trim()) {
        try {
            const parsed = JSON.parse(value);
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch {
            return {};
        }
    }

    return {};
}

function newId() {
    return `call_${crypto.randomBytes(8).toString('hex')}`;
}

// --- OpenAI chat completions (and compatible servers) ---

type OpenAiMessage = {
    role: string;
    content?: string | null;
    tool_calls?: {
        id: string;
        type: 'function';
        function: {name: string; arguments: string};
    }[];
    tool_call_id?: string;
    [key: string]: unknown;
};

async function completeOpenAi({config, system, messages, tools, signal}: CompleteArgs) {
    const body: Record<string, unknown> = {
        model: config.model,
        messages: [
            {role: 'system', content: system},
            ...messages.map((message): OpenAiMessage => {
                if (message.role === 'user') {
                    return {role: 'user', content: message.content};
                }

                if (message.role === 'tool') {
                    return {
                        role: 'tool',
                        tool_call_id: message.toolCallId,
                        content: message.content,
                    };
                }

                if (message.raw?.provider === 'openai') {
                    return message.raw.data as OpenAiMessage;
                }

                return {
                    role: 'assistant',
                    content: message.content || null,
                    ...(message.toolCalls?.length
                        ? {
                              tool_calls: message.toolCalls.map((call) => ({
                                  id: call.id,
                                  type: 'function' as const,
                                  function: {
                                      name: call.name,
                                      arguments: JSON.stringify(call.args),
                                  },
                              })),
                          }
                        : {}),
                };
            }),
        ],
    };

    if (tools.length) {
        body.tools = tools.map((tool) => ({
            type: 'function',
            function: {
                name: tool.name,
                description: tool.description,
                parameters: tool.inputSchema,
            },
        }));
    }

    const data = (await postJson(
        'openai',
        `${trimSlash(config.baseUrl || 'https://api.openai.com/v1')}/chat/completions`,
        config.apiKey ? {authorization: `Bearer ${config.apiKey}`} : {},
        body,
        signal,
    )) as {choices?: {message?: OpenAiMessage}[]};

    const message = data?.choices?.[0]?.message;

    if (!message) {
        throw new SumgreyError(502, 'AI_PROVIDER_ERROR', 'openai: empty answer');
    }

    const toolCalls = (message.tool_calls ?? []).map((call) => ({
        id: call.id || newId(),
        name: call.function?.name,
        args: parseArgs(call.function?.arguments),
    }));

    // keep only what the API accepts back
    const raw: OpenAiMessage = {
        role: 'assistant',
        content: message.content ?? null,
        ...(message.tool_calls?.length
            ? {
                  tool_calls: message.tool_calls.map((call, index) => ({
                      ...call,
                      id: toolCalls[index].id,
                      function: {
                          name: call.function.name,
                          arguments:
                              typeof call.function.arguments === 'string'
                                  ? call.function.arguments
                                  : JSON.stringify(call.function.arguments),
                      },
                  })),
              }
            : {}),
    };

    return {
        content: typeof message.content === 'string' ? message.content : '',
        toolCalls,
        raw: {provider: 'openai' as const, data: raw},
    };
}

// --- Anthropic Messages API ---

type AnthropicBlock = {type: string; [key: string]: unknown};
type AnthropicMessage = {
    role: 'user' | 'assistant';
    content: AnthropicBlock[];
};

async function completeAnthropic({config, system, messages, tools, signal}: CompleteArgs) {
    const converted: AnthropicMessage[] = [];

    const push = (role: 'user' | 'assistant', blocks: AnthropicBlock[]) => {
        const last = converted[converted.length - 1];

        if (last && last.role === role) {
            last.content.push(...blocks);
        } else {
            converted.push({role, content: blocks});
        }
    };

    messages.forEach((message) => {
        if (message.role === 'user') {
            push('user', [{type: 'text', text: message.content || ' '}]);
        } else if (message.role === 'tool') {
            push('user', [
                {
                    type: 'tool_result',
                    tool_use_id: message.toolCallId,
                    content: message.content,
                },
            ]);
        } else if (message.raw?.provider === 'anthropic') {
            push('assistant', message.raw.data as AnthropicBlock[]);
        } else {
            push('assistant', [
                ...(message.content ? [{type: 'text', text: message.content}] : []),
                ...(message.toolCalls ?? []).map((call) => ({
                    type: 'tool_use',
                    id: call.id,
                    name: call.name,
                    input: call.args,
                })),
            ]);
        }
    });

    const data = (await postJson(
        'anthropic',
        `${trimSlash(config.baseUrl || 'https://api.anthropic.com')}/v1/messages`,
        {'x-api-key': config.apiKey, 'anthropic-version': '2023-06-01'},
        {
            model: config.model,
            max_tokens: 8192,
            system,
            messages: converted,
            ...(tools.length
                ? {
                      tools: tools.map((tool) => ({
                          name: tool.name,
                          description: tool.description,
                          input_schema: tool.inputSchema,
                      })),
                  }
                : {}),
        },
        signal,
    )) as {content?: AnthropicBlock[]};

    const blocks = data?.content ?? [];

    return {
        content: blocks
            .filter((block) => block.type === 'text')
            .map((block) => String(block.text ?? ''))
            .join('\n')
            .trim(),
        toolCalls: blocks
            .filter((block) => block.type === 'tool_use')
            .map((block) => ({
                id: String(block.id),
                name: String(block.name),
                args: parseArgs(block.input),
            })),
        raw: {provider: 'anthropic' as const, data: blocks},
    };
}

// --- Google Gemini generateContent ---

type GeminiPart = {
    text?: string;
    thought?: boolean;
    thoughtSignature?: string;
    functionCall?: {id?: string; name: string; args?: Record<string, unknown>};
    functionResponse?: {
        id?: string;
        name: string;
        response: Record<string, unknown>;
    };
    [key: string]: unknown;
};
type GeminiContent = {role: 'user' | 'model'; parts: GeminiPart[]};

// documented value for function calls that were not produced by Gemini itself
const SKIP_SIGNATURE = 'skip_thought_signature_validator';

function toGeminiResponse(content: string) {
    try {
        const parsed = JSON.parse(content);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? parsed
            : {result: parsed};
    } catch {
        return {result: content};
    }
}

async function completeGemini({config, system, messages, tools, signal}: CompleteArgs) {
    const contents: GeminiContent[] = [];

    const push = (role: 'user' | 'model', parts: GeminiPart[]) => {
        const last = contents[contents.length - 1];

        if (last && last.role === role && role === 'user' && parts[0]?.functionResponse) {
            last.parts.push(...parts);
        } else {
            contents.push({role, parts});
        }
    };

    messages.forEach((message) => {
        if (message.role === 'user') {
            push('user', [{text: message.content || ' '}]);
        } else if (message.role === 'tool') {
            push('user', [
                {
                    functionResponse: {
                        ...(message.toolCallId.startsWith('call_') ? {} : {id: message.toolCallId}),
                        name: message.name,
                        response: toGeminiResponse(message.content),
                    },
                },
            ]);
        } else if (message.raw?.provider === 'gemini') {
            push('model', message.raw.data as GeminiPart[]);
        } else {
            push('model', [
                ...(message.content ? [{text: message.content}] : []),
                ...(message.toolCalls ?? []).map((call, index) => ({
                    functionCall: {name: call.name, args: call.args},
                    ...(index === 0 ? {thoughtSignature: SKIP_SIGNATURE} : {}),
                })),
            ]);
        }
    });

    const data = (await postJson(
        'gemini',
        `${trimSlash(config.baseUrl || 'https://generativelanguage.googleapis.com')}/v1beta/models/${encodeURIComponent(config.model)}:generateContent`,
        {'x-goog-api-key': config.apiKey},
        {
            systemInstruction: {parts: [{text: system}]},
            contents,
            ...(tools.length
                ? {
                      tools: [
                          {
                              functionDeclarations: tools.map((tool) => ({
                                  name: tool.name,
                                  description: tool.description,
                                  parameters: tool.inputSchema,
                              })),
                          },
                      ],
                  }
                : {}),
        },
        signal,
    )) as {
        candidates?: {content?: GeminiContent; finishReason?: string}[];
        promptFeedback?: {blockReason?: string};
    };

    const candidate = data?.candidates?.[0];

    if (!candidate?.content?.parts) {
        const reason =
            data?.promptFeedback?.blockReason || candidate?.finishReason || 'empty answer';
        throw new SumgreyError(502, 'AI_PROVIDER_ERROR', `gemini: ${reason}`);
    }

    const parts = candidate.content.parts;

    return {
        content: parts
            .filter((part) => typeof part.text === 'string' && !part.thought)
            .map((part) => part.text)
            .join('')
            .trim(),
        toolCalls: parts
            .filter((part) => part.functionCall)
            .map((part) => ({
                id: part.functionCall?.id || newId(),
                name: String(part.functionCall?.name),
                args: parseArgs(part.functionCall?.args),
            })),
        raw: {provider: 'gemini' as const, data: parts},
    };
}

export async function complete(args: CompleteArgs): Promise<AiCompletion> {
    switch (args.config.provider) {
        case 'openai':
            return completeOpenAi(args);
        case 'anthropic':
            return completeAnthropic(args);
        case 'gemini':
            return completeGemini(args);
        default:
            throw new SumgreyError(400, 'AI_NOT_CONFIGURED', 'Unknown AI provider');
    }
}
