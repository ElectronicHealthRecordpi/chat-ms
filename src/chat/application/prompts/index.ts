// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Application — prompt registry
// Exposes `buildSystemPrompt(chatKind, ctx)` which selects the correct
// specialisation. Both specialisations share the same format and clinical
// safety rules; they differ in tone, vocabulary, and what they may surface.
// ─────────────────────────────────────────────────────────────────────────────

import { buildPatientAssistantSystemPrompt, PatientAssistantContext } from './patient_assistant.prompt';
import { buildClinicalAssistantSystemPrompt, ClinicalAssistantContext } from './clinical_assistant.prompt';

export type ChatKind = 'PATIENT_ASSISTANT' | 'CLINICAL_ASSISTANT';

export interface SystemPromptInput {
    chatKind: ChatKind;
    patientId?: string;
    patientContext?: string;
    patientSummary?: string;
    doctorName?: string;
    patientName?: string;
    specialty?: string;
    upcomingAppointments?: string;
    diseaseRecommendations?: string;
}

export const buildSystemPrompt = (input: SystemPromptInput): string => {
    if (input.chatKind === 'PATIENT_ASSISTANT') {
        const ctx: PatientAssistantContext = {
            patientId: input.patientId,
            patientContext: input.patientContext,
            patientName: input.patientName,
            doctorName: input.doctorName,
            specialty: input.specialty,
            upcomingAppointments: input.upcomingAppointments,
            diseaseRecommendations: input.diseaseRecommendations,
        };
        return buildPatientAssistantSystemPrompt(ctx);
    }

    // CLINICAL_ASSISTANT
    const ctx: ClinicalAssistantContext = {
        patientId: input.patientId,
        patientContext: input.patientContext,
        doctorName: input.doctorName,
        specialty: input.specialty,
        patientSummary: input.patientSummary,
    };
    return buildClinicalAssistantSystemPrompt(ctx);
};

export { sanitizeAssistantOutput } from './assistant.prompt';
