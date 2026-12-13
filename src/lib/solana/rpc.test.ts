import { expect, it, vi } from "vitest";
import { SolanaRpc } from "./rpc";

function reply(result: unknown, error?: { code: number; message: string }) {
  return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, ...(error ? { error } : { result }) }), { status: 200 });
}

it("meters Helius credits per page, skips failed responses, and counts through wrappers", async () => {
  const fetchImpl = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(reply({ data: [], paginationToken: null }))
    .mockResolvedValueOnce(reply(null, { code: -32602, message: "bad" }))
    .mockResolvedValueOnce(reply([]));
  const rpc = new SolanaRpc({ url: "https://rpc.test/?api-key=secret", fetchImpl, requestsPerSecond: 1000 });
  const wrapper = Object.create(rpc) as SolanaRpc;
  await wrapper.getFirstTransactions("wallet", 1);
  await expect(rpc.getTransactionsForAddress("pool", { fromTime: 1, toTime: 2, mint: "mint" })).rejects.toThrow(/bad/);
  await wrapper.getSignaturesForAddress("wallet");
  expect(rpc.usage()).toEqual({ calls: { getTransactionsForAddress: 2, getSignaturesForAddress: 1 }, credits: 11 });
});

it("asks for finalized, successful, oldest-first history filtered by mint", async () => {
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(reply({ data: [], paginationToken: null }));
  const rpc = new SolanaRpc({ url: "https://rpc.test/", fetchImpl, requestsPerSecond: 1000 });
  await rpc.getTransactionsForAddress("pool", { fromTime: 10, toTime: 20, mint: "mint", paginationToken: "5:1" });
  const body = JSON.parse(String(fetchImpl.mock.calls[0][1]?.body));
  expect(body.params[1]).toMatchObject({
    transactionDetails: "full", encoding: "jsonParsed", commitment: "finalized", sortOrder: "asc", paginationToken: "5:1",
    filters: { blockTime: { gte: 10, lt: 20 }, status: "succeeded", tokenTransfer: { mint: "mint" } },
  });
});
