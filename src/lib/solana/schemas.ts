import { z } from "zod";

const accountKey = z.object({
  pubkey: z.string(),
  signer: z.boolean(),
  writable: z.boolean(),
});

const tokenBalance = z.object({
  accountIndex: z.number(),
  mint: z.string(),
  owner: z.string().optional(),
  uiTokenAmount: z.object({ amount: z.string(), decimals: z.number() }),
});

const instruction = z.object({
  programId: z.string(),
  program: z.string().optional(),
  parsed: z.unknown().optional(),
});

/** The subset of a `jsonParsed` getTransaction result this app reads. */
export const parsedTransaction = z.object({
  slot: z.number(),
  blockTime: z.number().nullable(),
  version: z.union([z.literal("legacy"), z.number()]).optional(),
  meta: z
    .object({
      err: z.unknown(),
      fee: z.number(),
      preBalances: z.array(z.number()),
      postBalances: z.array(z.number()),
      preTokenBalances: z.array(tokenBalance).nullable().optional(),
      postTokenBalances: z.array(tokenBalance).nullable().optional(),
      innerInstructions: z
        .array(z.object({ index: z.number(), instructions: z.array(instruction) }))
        .nullable()
        .optional(),
    })
    .nullable(),
  transaction: z.object({
    signatures: z.array(z.string()).min(1),
    message: z.object({
      accountKeys: z.array(accountKey).min(1),
      instructions: z.array(instruction),
    }),
  }),
});

export type ParsedTransaction = z.infer<typeof parsedTransaction>;

export const signatureInfo = z.object({
  signature: z.string(),
  slot: z.number(),
  blockTime: z.number().nullable().optional(),
  err: z.unknown(),
});

export type SignatureInfo = z.infer<typeof signatureInfo>;
