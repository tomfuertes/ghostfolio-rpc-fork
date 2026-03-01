const JSON_RPC_VERSION = '2.0';

export async function getBlockNumber(
  rpcUrl: string,
  extraHeaders?: Record<string, string>
): Promise<number> {
  const response = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
    body: JSON.stringify({
      jsonrpc: JSON_RPC_VERSION,
      method: 'eth_blockNumber',
      params: [],
      id: 1
    })
  });

  const json = await response.json();

  if (json.error) {
    throw new Error(`eth_blockNumber failed: ${json.error.message}`);
  }

  return parseInt(json.result, 16);
}

export async function ethGetLogs(
  rpcUrl: string,
  params: {
    address: string;
    topics: string[];
    fromBlock: string;
    toBlock: string;
  },
  extraHeaders?: Record<string, string>
): Promise<{ topics: string[]; data: string; blockNumber: string }[]> {
  const response = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
    body: JSON.stringify({
      jsonrpc: JSON_RPC_VERSION,
      method: 'eth_getLogs',
      params: [params],
      id: 1
    })
  });

  const json = await response.json();

  if (json.error) {
    throw new Error(`eth_getLogs failed: ${json.error.message}`);
  }

  return json.result ?? [];
}

export async function ethCall(
  rpcUrl: string,
  params: { to: string; data: string },
  extraHeaders?: Record<string, string>
): Promise<string> {
  const response = await fetch(rpcUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...extraHeaders },
    body: JSON.stringify({
      jsonrpc: JSON_RPC_VERSION,
      method: 'eth_call',
      params: [params, 'latest'],
      id: 1
    })
  });

  const json = await response.json();

  if (json.error) {
    throw new Error(`eth_call failed: ${json.error.message}`);
  }

  return json.result;
}
