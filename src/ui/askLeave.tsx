import { ask } from './Ask'

/** Before one of your own characters leaves a campaign. */
export const askLeave = (name: string, campaign: string) => ask({ title: `Take ${name} out of ${campaign}?`, yes: 'Leave campaign', danger: true,
  body: <p>The character stays yours, and goes back to its own rules.</p> })
