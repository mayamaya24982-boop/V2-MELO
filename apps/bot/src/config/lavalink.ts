import { parseBoolean } from '@melo/shared';

/**
 * Validation for the Lavalink node configuration.
 *
 * Kept separate from `env.ts` so it can be tested directly, and so the rules
 * live next to the library behaviour they exist to prevent.
 *
 * Background: `lavalink-client`'s `LavalinkNode` constructor throws
 *
 *     SyntaxError: If secure is true, then the port must be 443
 *
 * for *any* `secure: true` whose port is not 443 (`dist/index.mjs`, validated
 * unconditionally in the constructor). That throw happens while building the
 * manager, before a socket is ever opened, and it is not caught by the node
 * error handlers — so one wrong character in a panel variable takes the entire
 * bot offline with a stack trace that never names the variable.
 *
 * Two separate faults get confused here, so both are reported separately:
 *
 *   1. `secure` should almost always be false. Wings terminates TLS in front of
 *      the allocation; Lavalink itself serves plain HTTP. Turning this on does
 *      not "enable TLS", it just makes the client speak https.
 *   2. A port that is not 443 cannot be used with `secure: true` at all.
 */

export interface LavalinkNodeInput {
  id: string;
  host: string;
  port: number;
  authorization: string;
  secure: boolean;
}

export interface LavalinkConfigInput {
  host: string;
  port: number;
  password: string;
  /** Raw env value; may be misspelled, which is itself reportable. */
  secureRaw: string | undefined;
  nodeId: string;
  extraNodesRaw?: string;
}

export interface LavalinkValidation {
  /** Nodes that are safe to hand to `LavalinkManager`. */
  nodes: LavalinkNodeInput[];
  /** Problems that downgraded or dropped a node. */
  problems: string[];
  /**
   * True when at least one node was dropped because of a configuration fault.
   * The caller starts the bot without audio instead of crashing, and reports
   * these problems at startup.
   */
  degraded: boolean;
}

/** TLS is only meaningful on the standard https port, per the client's own check. */
export const SECURE_PORT = 443;

/**
 * Describe why `secure`/`port` cannot be used together, or `null` when fine.
 * Mirrors the client's throw rather than guessing at it.
 */
export function describeSecurePortProblem(secure: boolean, port: number): string | null {
  if (!secure) return null;
  if (port === SECURE_PORT) return null;
  return (
    `LAVALINK_SECURE=true requires LAVALINK_PORT=443, but the port is ${port}. ` +
    'These cannot both be true, and the bot would refuse to start. ' +
    'Unless you terminate TLS with a reverse proxy in front of Lavalink, set LAVALINK_SECURE=false.'
  );
}

/**
 * Parse one extra-node entry.
 *
 * Two formats are accepted because the original one was never documented and
 * is already in use, while `host:port:password` cannot express an id or the
 * secure flag unambiguously:
 *
 *   host:port:password                 (original, id becomes extra-N)
 *   id|host|port|password[|secure]     (explicit)
 */
function parseExtraNodes(raw: string): { nodes: LavalinkNodeInput[]; problems: string[] } {
  const nodes: LavalinkNodeInput[] = [];
  const problems: string[] = [];
  if (!raw.trim()) return { nodes, problems };

  for (const [index, entry] of raw.split(',').entries()) {
    const trimmed = entry.trim();
    if (!trimmed) continue;

    const explicit = trimmed.includes('|');
    const fields = explicit ? trimmed.split('|') : trimmed.split(':');
    const id = (explicit ? fields[0] : undefined) ?? `extra-${index + 1}`;
    const host = explicit ? fields[1] : fields[0];
    const port = explicit ? fields[2] : fields[1];
    const authorization = explicit ? fields[3] : fields[2];
    const secureField = explicit ? fields[4] : undefined;

    if (!host || !authorization) {
      problems.push(
        `LAVALINK_EXTRA_NODES entry "${trimmed}" is incomplete — use host:port:password or id|host|port|password. It was skipped.`
      );
      continue;
    }

    const portNumber = Number(port ?? 2333);
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
      problems.push(`LAVALINK_EXTRA_NODES entry "${trimmed}" has an invalid port "${port}" — skipped.`);
      continue;
    }

    const secureBool = parseBoolean(secureField) ?? false;
    const portProblem = describeSecurePortProblem(secureBool, portNumber);
    if (portProblem) {
      problems.push(`LAVALINK_EXTRA_NODES entry "${id}" cannot be used: ${portProblem} It was skipped.`);
      continue;
    }

    nodes.push({ id, host, port: portNumber, authorization: authorization ?? '', secure: secureBool });
  }
  return { nodes, problems };
}

/**
 * Validate and normalise the whole Lavalink configuration.
 *
 * Never throws: a broken node config yields zero nodes and a list of problems,
 * which is the difference between "music is down" and "the bot is down".
 */
export function validateLavalinkConfig(input: LavalinkConfigInput): LavalinkValidation {
  const problems: string[] = [];

  if (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535) {
    return {
      nodes: [],
      problems: [
        `LAVALINK_PORT is "${input.port}", which is not a valid port. ` +
          'Use the port allocated to the Lavalink server in the panel (Lavalink defaults to 2333).'
      ],
      degraded: true
    };
  }

  const secure = parseBoolean(input.secureRaw);
  if (secure === undefined) {
    problems.push(
      `LAVALINK_SECURE="${input.secureRaw}" is not a boolean, so it was treated as false. ` +
        'Use exactly true or false.'
    );
  }
  const secureBool = secure ?? false;

  const portProblem = describeSecurePortProblem(secureBool, input.port);
  if (portProblem) {
    // The only configuration the client will not even construct. Drop the node
    // rather than passing it through and crashing the process.
    return { nodes: [], problems: [...problems, `${portProblem} No audio node was registered.`], degraded: true };
  }

  const extra = parseExtraNodes(input.extraNodesRaw ?? '');
  problems.push(...extra.problems);

  return {
    nodes: [
      {
        id: input.nodeId,
        host: input.host,
        port: input.port,
        authorization: input.password,
        secure: secureBool
      },
      ...extra.nodes
    ],
    problems,
    degraded: extra.problems.length > 0
  };
}
