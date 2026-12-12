import { createWalletClient, encodeFunctionData, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base, baseSepolia } from 'viem/chains';

const EXECUTE_ABI = [
  {
    type: 'function',
    name: 'executeHandover',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'owner', type: 'address' }],
    outputs: [],
  },
];

/**
 * Optional permissionless gas-only relayer for pro-tier watchers once a plan
 * reaches Executable (7-day challenge elapsed). Fails closed if key is unset.
 */
export async function relayExecuteHandover(env, contractAddress, ownerAddress) {
  if (!env.RELAYER_PRIVATE_KEY || !env.BASE_RPC_URL) {
    return { relayed: false, reason: 'unconfigured' };
  }
  const chain = Number(env.CHAIN_ID || 8453) === 84532 ? baseSepolia : base;
  const account = privateKeyToAccount(env.RELAYER_PRIVATE_KEY);
  const client = createWalletClient({
    account,
    chain,
    transport: http(env.BASE_RPC_URL),
  });
  const data = encodeFunctionData({
    abi: EXECUTE_ABI,
    functionName: 'executeHandover',
    args: [ownerAddress],
  });
  const hash = await client.sendTransaction({ to: contractAddress, data });
  return { relayed: true, hash };
}
