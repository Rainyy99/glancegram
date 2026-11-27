/**
 * Rule-based reply drafter for GlanceGram.
 *
 * Design rule for the hackathon: the draft MUST work with zero paid AI keys.
 * These heuristics cover the common cases in team/community chats
 * (questions, scheduling, thanks, urgency, approval requests) in both
 * Indonesian and English — the two languages of the chats we live in.
 * Drafts are kept short (<= ~90 chars) so they stay glanceable on a
 * 576x288 monochrome display. The server can optionally upgrade a draft
 * with an OpenAI-compatible LLM when env vars are set; this module is the
 * always-available fallback.
 */

const ID_MARKERS = [
  ' gw ', ' gua ', ' lo ', ' lu ', ' udah', ' belum', ' gimana', ' kapan',
  ' besok', ' nanti', ' jam ', ' makasih', ' terima kasih', ' siap',
  ' tolong', ' bisa ', ' nggak', ' enggak', ' ya ', ' dong', ' nih ',
  ' kemarin', ' banget', ' aja', ' deh', ' kak', ' bang', ' mbak', ' mas ',
];

function isIndonesian(text) {
  const padded = ` ${text.toLowerCase()} `;
  return ID_MARKERS.some((m) => padded.includes(m));
}

function firstName(fullName) {
  return (fullName || '').trim().split(/\s+/)[0] || '';
}

/** Pull a clock time like "jam 3", "jam 10.30", "15:00" out of the text. */
function extractTime(text) {
  const m =
    text.match(/jam\s+(\d{1,2})(?:[.:](\d{2}))?/i) ||
    text.match(/\b(\d{1,2})[:.](\d{2})\b/);
  if (!m) return null;
  const hh = m[1];
  const mm = m[2] || '00';
  return `${hh}.${mm}`;
}

function isQuestion(text) {
  const t = text.trim();
  if (t.includes('?')) return true;
  return /^(apa|apakah|kapan|gimana|bagaimana|kenapa|mengapa|siapa|bisa|boleh|ada|udah|belum|what|when|how|why|who|can|could|is|are|do|does|did)\b/i.test(t);
}

/**
 * Generate a draft reply for a stored message.
 * @param {{senderName: string, text: string}} message
 * @returns {string} draft reply text
 */
export function generateDraft(message) {
  const text = (message.text || '').trim();
  const lower = text.toLowerCase();
  const id = isIndonesian(text);
  const name = firstName(message.senderName);
  const time = extractTime(text);

  // Thanks / gratitude -> warm acknowledgement.
  if (/(makasih|terima kasih|thanks|thank you|thx)/.test(lower)) {
    return id ? 'Sama-sama! Senang bisa membantu.' : "You're welcome! Happy to help.";
  }

  // Urgency -> promise priority handling.
  if (/(urgent|asap|darurat|penting banget|segera|emergency)/.test(lower)) {
    return id
      ? 'Siap, ini saya prioritaskan sekarang. Saya kabari begitu ada progres.'
      : "Got it — I'm treating this as priority now. I'll update you as soon as there's progress.";
  }

  // Approval / decision requests.
  if (/(setuju|oke\?|ok\?|boleh\?|approve|approval|go ahead|lolos\?)/.test(lower) && isQuestion(text)) {
    return id
      ? 'Setuju, silakan dilanjutkan. Kabari saya kalau ada kendala.'
      : 'Approved — please go ahead. Ping me if anything blocks you.';
  }

  // Scheduling: deploy / meeting / time mentions -> confirm + echo the time.
  if (/(deploy|meeting|rapat|jadwal|pindah|reschedule|call|zoom|gmeet)/.test(lower) || time) {
    if (id) {
      return time
        ? `Siap, noted — jam ${time} saya usahakan hadir/cek. Makasih infonya${name ? `, ${name}` : ''}.`
        : 'Siap, noted jadwalnya. Saya sesuaikan di sisi saya.';
    }
    return time
      ? `Noted — ${time} works for me. Thanks for the update${name ? `, ${name}` : ''}.`
      : 'Noted, thanks — I will adjust on my side.';
  }

  // Questions -> honest "checking, will report back" draft.
  if (isQuestion(text)) {
    return id
      ? 'Baik, saya cek dulu ya. Saya kabari lagi sebentar lagi dengan jawabannya.'
      : "Good question — let me check and I'll get back to you shortly with the answer.";
  }

  // FYI / statements -> short acknowledgement with follow-up promise.
  return id
    ? 'Diterima, makasih infonya. Saya tindaklanjuti dari sisi saya.'
    : "Got it, thanks for the update — I'll follow up on my side.";
}

/** True when the message probably expects a reply (drives digest priority). */
export function needsReply(message) {
  const text = (message.text || '').trim();
  if (!text) return false;
  if (isQuestion(text)) return true;
  const lower = text.toLowerCase();
  return /(tolong|please|minta|bisa minta|urgent|asap|setuju\?|oke\?|ok\?)/.test(lower);
}
