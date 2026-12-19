// Happiness lives in shared/src/happiness.ts: one table for the client and the server, because the
// server compares `happiness` between the two and a second copy here could only drift.
export { addHappiness, happyEnough, evoTimeOk, HAPPINESS_START, HAPPINESS_MAX, HAPPINESS_MIN, HAPPINESS_LEGACY, HAPPY_EVOLVE, STEPS_PER_HAPPINESS, type HappinessEvent } from "@pn/shared";
