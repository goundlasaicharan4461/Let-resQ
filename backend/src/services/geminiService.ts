import { GoogleGenAI, ThinkingLevel } from '@google/genai';

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function isGeminiConfigured(): boolean {
  const apiKey = process.env.GEMINI_API_KEY;
  return Boolean(apiKey && apiKey !== 'MY_GEMINI_API_KEY');
}

export async function generateCoordinatorSummary(contextPayload: {
  incidentTitle: string;
  locationName: string;
  severity: string;
  weatherRisk: string;
  routeStatus: string;
  shortageCount: number;
  selectedVehicle: string;
  missingInfo: string[];
}): Promise<{ summary: string; aiEnhanced: boolean }> {
  const client = createGeminiClient();
  if (!client) {
    return {
      summary: `Deterministic Coordinator Brief: ${contextPayload.incidentTitle} at ${contextPayload.locationName} (${contextPayload.severity}). Weather risk is ${contextPayload.weatherRisk}, route status is ${contextPayload.routeStatus}, supply shortages identified: ${contextPayload.shortageCount}, primary candidate vehicle: ${contextPayload.selectedVehicle}. Human approval is required before dispatch.`,
      aiEnhanced: false,
    };
  }

  try {
    const response = await client.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Summarize this emergency response plan for an operations commander in 2–3 concise, factual sentences based strictly on the provided JSON. Do not invent numbers, routes, or claims not present in the input.\n\n${JSON.stringify(
        contextPayload
      )}`,
      config: {
        systemInstruction:
          'You are the Let-resQ AI Coordinator. Produce crisp, factual operational briefs grounded strictly in the provided structured agent outputs. Always remind operators that human approval is required before dispatch.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });
    const text = response.text?.trim();
    if (text) {
      return { summary: text, aiEnhanced: true };
    }
  } catch (err) {
    console.warn('Gemini summary fallback triggered:', err instanceof Error ? err.message : String(err));
  }

  return {
    summary: `Coordinator Brief: ${contextPayload.incidentTitle} at ${contextPayload.locationName} (${contextPayload.severity}). Weather risk: ${contextPayload.weatherRisk}; route verification: ${contextPayload.routeStatus}; shortages: ${contextPayload.shortageCount}; recommended unit: ${contextPayload.selectedVehicle}. Awaiting human approval.`,
    aiEnhanced: false,
  };
}

export async function answerEmergencyAssistantQuery(params: {
  question: string;
  role: string;
  groundingSnapshot: Record<string, unknown>;
}): Promise<{ answer: string; usedGemini: boolean; error?: string }> {
  const client = createGeminiClient();
  if (!client) {
    return {
      answer: '',
      usedGemini: false,
      error:
        'GEMINI_API_KEY is not configured in Settings > Secrets. Using structured operational query summary instead.',
    };
  }

  try {
    const response = await client.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Operator Role: ${params.role}\nOperator Question: ${params.question}\n\nAuthorized Application Snapshot (source of truth):\n${JSON.stringify(
        params.groundingSnapshot
      )}`,
      config: {
        systemInstruction:
          'You are the Let-resQ Emergency Intelligence Assistant. Answer strictly using the Authorized Application Snapshot provided. Clearly distinguish [DEMO] records from live records. Never fabricate sensor readings, coordinates, vehicle locations, or supply counts. If data is missing or unverified, say so explicitly.',
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      },
    });

    const text = response.text?.trim();
    if (!text) {
      return {
        answer: '',
        usedGemini: false,
        error: 'Gemini returned an empty response.',
      };
    }
    return { answer: text, usedGemini: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gemini request failed.';
    return { answer: '', usedGemini: false, error: msg };
  }
}
