export interface ColumnDraft {
  title: string
  prompt: string
}

export interface Template {
  id: string
  name: string
  columns: ColumnDraft[]
}

export const templates: [Template, ...Template[]] = [
  {
    id: 'went-well',
    name: 'Went well, went wrong, do better',
    columns: [
      { title: 'What went well', prompt: 'What should we keep doing?' },
      { title: 'What went wrong', prompt: 'What slowed us down or hurt?' },
      { title: 'What we can do better', prompt: 'What would you change next time?' },
    ],
  },
  {
    id: 'start-stop-continue',
    name: 'Start, stop, continue',
    columns: [
      { title: 'Start', prompt: 'What should we begin doing?' },
      { title: 'Stop', prompt: "What isn't helping?" },
      { title: 'Continue', prompt: 'What is working?' },
    ],
  },
  {
    id: 'four-ls',
    name: 'Liked, learned, lacked, longed for',
    columns: [
      { title: 'Liked', prompt: 'What did you enjoy?' },
      { title: 'Learned', prompt: 'What do you know now?' },
      { title: 'Lacked', prompt: 'What was missing?' },
      { title: 'Longed for', prompt: 'What do you wish we had?' },
    ],
  },
  { id: 'blank', name: 'Start from scratch', columns: [{ title: '', prompt: '' }] },
]
