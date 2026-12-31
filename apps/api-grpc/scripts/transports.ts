import { createClient, type Client } from "@connectrpc/connect";
import {
  createConnectTransport,
  createGrpcTransport,
  createGrpcWebTransport,
} from "@connectrpc/connect-node";
import { TechStoreService } from "../src/gen/techstore/v1/techstore_pb.js";

export type StoreClient = Client<typeof TechStoreService>;

/**
 * Every protocol and HTTP version the one port serves. gRPC is HTTP/2 only by
 * specification; Connect and gRPC-Web are tried on both.
 */
export const TRANSPORTS = [
  { name: "Connect / HTTP 1.1", make: createConnectTransport, httpVersion: "1.1" },
  { name: "Connect / HTTP 2", make: createConnectTransport, httpVersion: "2" },
  { name: "gRPC / HTTP 2", make: createGrpcTransport, httpVersion: "2" },
  { name: "gRPC-Web / HTTP 1.1", make: createGrpcWebTransport, httpVersion: "1.1" },
  { name: "gRPC-Web / HTTP 2", make: createGrpcWebTransport, httpVersion: "2" },
] as const;

export function connectClient(
  baseUrl: string,
  { make, httpVersion }: (typeof TRANSPORTS)[number],
): StoreClient {
  // createGrpcTransport takes no httpVersion: it is always HTTP/2.
  return createClient(TechStoreService, make({ baseUrl, httpVersion }));
}
