import { homedir } from 'node:os';
import { join } from 'node:path';

/** Where the service tells the agent's plugin how to reach it. */
export type AgentAddress = { port: number; token: string };

export const agentFile = (): string => join(homedir(), '.local', 'state', 'openchamber-nativephp', 'agent.json');
