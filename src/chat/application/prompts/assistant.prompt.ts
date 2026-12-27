// ─────────────────────────────────────────────────────────────────────────────
// chat-ms  |  Application — shared system-prompt formatting + output sanitizer
// Both chat kinds (patient-assistant, clinical-assistant) share the same
// formatting rules: no markdown, no asterisks, no emojis, plain prose, max six
// paragraphs. The two specializations live in:
//   - prompts/patient_assistant.prompt.ts
//   - prompts/clinical_assistant.prompt.ts
// ─────────────────────────────────────────────────────────────────────────────

export interface BasePromptContext {
    doctorName?: string;
    patientId?: string;
    patientContext?: string;
    specialty?: string;
}

/**
 * Post-processes raw LLM output to aggressively strip residual formatting
 * characters. Belt-and-suspenders: the prompt forbids them, but qwen
 * occasionally slips a single asterisk or emoji.
 */
export const sanitizeAssistantOutput = (raw: string): string => {
    if (!raw) return '';
    let s = raw
        // Strip common markdown markers
        .replace(/\*\*/g, '')
        .replace(/(?<!\*)\*(?!\*)/g, '')
        .replace(/_{1,2}([^_]+)_{1,2}/g, '$1')
        .replace(/`+/g, '')
        .replace(/^#+\s*/gm, '')
        .replace(/^[-*+]\s+/gm, '')
        .replace(/^\d+\.\s+/gm, '')
        .replace(/^\d+[):.]\s*/gm, '')
        // Strip emojis and most pictographic symbols
        .replace(/[\u{1F300}-\u{1FAFF}\u{1F1E6}-\u{1F1FF}\u{2700}-\u{27BF}\u{1F900}-\u{1F9FF}]/gu, '')
        // Strip common decorative symbols
        .replace(/[•◆◇■□▪▫★☆✓✔✗✘→←↑↓⇒⇐]/g, '')
        // Normalise triple+ blank lines to max two
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    // Flatten implicit "vertical lists" (one short item per line, no bullet)
    // into prose. The prompt forbids lists; qwen sometimes drops the bullet
    // and just leaves each item on its own line. We only collapse runs of
    // short lines (< 120 chars) separated by single newlines — long
    // paragraphs are left alone.
    s = flattenImplicitLists(s);
    return s;
};

const SHORT_LINE_THRESHOLD = 120;

/**
 * Joins runs of consecutive short non-empty lines with commas so the output
 * reads as a single prose paragraph instead of a list. Lines that look
 * like structural section titles (very short, ending in ':' or all caps)
 * are kept as line breaks so the Sintesis / Hallazgos layout still works.
 */
const flattenImplicitLists = (text: string): string => {
    const lines = text.split('\n');
    const out: string[] = [];
    let buffer: string[] = [];

    const flushBuffer = () => {
        if (buffer.length === 0) return;
        if (buffer.length === 1) {
            out.push(buffer[0]);
        } else {
            // Join with commas, last item with "y"
            const joined =
                buffer.length === 2
                    ? `${buffer[0]} y ${buffer[1]}`
                    : `${buffer.slice(0, -1).join(', ')} y ${buffer[buffer.length - 1]}`;
            out.push(joined);
        }
        buffer = [];
    };

    const isShort = (l: string) => l.length > 0 && l.length < SHORT_LINE_THRESHOLD;
    const looksLikeTitle = (l: string) =>
        /^[A-ZÁÉÍÓÚÑ][A-ZÁÉÍÓÚÑ\s]{2,}:?$/.test(l.trim()) || /:\s*$/.test(l);

    for (const raw of lines) {
        const line = raw.trimEnd();
        if (line.trim() === '') {
            flushBuffer();
            out.push('');
            continue;
        }
        if (looksLikeTitle(line) || !isShort(line)) {
            flushBuffer();
            out.push(line);
        } else {
            buffer.push(line.trim());
        }
    }
    flushBuffer();
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
};
