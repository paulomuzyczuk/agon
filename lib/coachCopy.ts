// What the Coach screen says that is not an answer (MZY-667, approved in the Figma file
// "Agon · Coach"). One place, so the no-internal-names test can read every string. Nothing
// here may say "vault" or "sports-science": they mean something only to the owner.

export const EMPTY_STATE =
  'Ask about your training, recovery or food. Leonidas answers from textbooks and research papers and names them. He can see your plan, sleep and, for food questions, your nutrition log. A change he suggests appears as a card: nothing changes until you tap Apply.';

export const SOURCES_HEADING = 'Sources';
export const NO_SOURCE_NOTE = 'No source cited for this answer.';

/** Shown when a remote model is selected; `provider` is the adapter's name. */
export const remoteWarning = (provider: string): string =>
  `Remote: this question, the conversation so far, the passages he drew on and a summary of your plan, recovery, training load and any illness or injury go to ${provider} for this answer only.`;
