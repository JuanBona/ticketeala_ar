// Consumer of the Redis stream `verify.results` (D23): reads each engine result, stores it and acknowledges it.
import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import { readRedisSettings } from './verify-queue.js';
import type { VerifyResult } from './verify-result-rules.js';
import { VerifyResultService } from './verify-result.service.js';

export const VERIFY_RESULTS_STREAM = 'verify.results';
/** The contract puts the JSON in this field of each stream entry. */
export const RESULT_FIELD = 'resultado';
export const RESULTS_CONSUMER_GROUP = 'api';
const CONSUMER_NAME = 'api-1';
/** How long one read waits for new results before looping, so shutdown is never stuck. */
const BLOCK_MILLISECONDS = 5000;
const BATCH_SIZE = 10;

type StreamEntry = [id: string, fields: string[]];

@Injectable()
export class VerifyResultConsumer implements OnModuleDestroy {
  private readonly logger = new Logger(VerifyResultConsumer.name);
  private connection: Redis | undefined;
  private running = false;

  constructor(private readonly results: VerifyResultService) {}

  /** Called from main.ts only, so tests that build the app never need Redis. */
  async start(): Promise<void> {
    this.connection = new Redis(readRedisSettings(process.env));
    await this.ensureGroup(this.connection);
    this.running = true;
    void this.readLoop(this.connection);
  }

  async onModuleDestroy(): Promise<void> {
    this.running = false;
    await this.connection?.quit();
  }

  /** Creates the consumer group (and the stream) the first time; "already exists" is expected after that. */
  private async ensureGroup(connection: Redis): Promise<void> {
    try {
      await connection.xgroup(
        'CREATE',
        VERIFY_RESULTS_STREAM,
        RESULTS_CONSUMER_GROUP,
        '0',
        'MKSTREAM',
      );
    } catch (error) {
      if (!String(error).includes('BUSYGROUP')) {
        throw error;
      }
    }
  }

  private async readLoop(connection: Redis): Promise<void> {
    while (this.running) {
      try {
        const entries = await this.readBatch(connection);
        for (const entry of entries) {
          await this.handle(connection, entry);
        }
      } catch (error) {
        if (this.running) {
          this.logger.error(
            `Fallo leyendo ${VERIFY_RESULTS_STREAM}: ${String(error)}`,
          );
        }
      }
    }
  }

  private async readBatch(connection: Redis): Promise<StreamEntry[]> {
    const response = (await connection.xreadgroup(
      'GROUP',
      RESULTS_CONSUMER_GROUP,
      CONSUMER_NAME,
      'COUNT',
      BATCH_SIZE,
      'BLOCK',
      BLOCK_MILLISECONDS,
      'STREAMS',
      VERIFY_RESULTS_STREAM,
      '>',
    )) as [string, StreamEntry[]][] | null;
    return response?.[0]?.[1] ?? [];
  }

  /**
   * D23: the message is acknowledged only after the database write. If storing fails it stays
   * pending in the group, so the result is not lost and can be inspected or replayed.
   */
  private async handle(
    connection: Redis,
    [id, fields]: StreamEntry,
  ): Promise<void> {
    try {
      await this.results.apply(parseResult(fields));
      await connection.xack(VERIFY_RESULTS_STREAM, RESULTS_CONSUMER_GROUP, id);
    } catch (error) {
      this.logger.error(
        `No se pudo guardar el resultado ${id} de ${VERIFY_RESULTS_STREAM}: ${String(error)}`,
      );
    }
  }
}

/** Reads the JSON stored in the `resultado` field of a stream entry. */
export function parseResult(fields: string[]): VerifyResult {
  const position = fields.indexOf(RESULT_FIELD);
  if (position === -1) {
    throw new Error(`Mensaje sin campo "${RESULT_FIELD}": ${fields.join(' ')}`);
  }
  return JSON.parse(fields[position + 1]) as VerifyResult;
}
