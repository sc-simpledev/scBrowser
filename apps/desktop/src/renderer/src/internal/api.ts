export const api = () => window.scbInternal

/** Shows or hides the accent wash behind the page. */
export const applyTint = (on: boolean) => document.documentElement.toggleAttribute('data-tint', on)

/** Performance Mode's plainer drawing: see tokens.css. */
export const applyPerformance = (on: boolean) => document.documentElement.toggleAttribute('data-performance', on)
