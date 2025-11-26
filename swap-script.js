// swap-script.js
// Uniswap V4 Single-Hop Swap Script for Sepolia Testnet
// Run with: ts-node swap-script.ts (after npm install ts-node typescript @types/node)
// Dependencies: npm install @uniswap/v4-sdk @uniswap/sdk-core @uniswap/universal-router-sdk ethers@5

const { ethers } = require("ethers");
const { Actions, V4Planner } = require("@uniswap/v4-sdk");
const { CommandType, RoutePlanner } = require("@uniswap/universal-router-sdk");

// Sepolia Testnet Configuration
const CHAIN_ID = 11155111;
const RPC_URL = "https://rpc.sepolia.org"; // Or your preferred Sepolia RPC (e.g., Infura/Alchemy)
const PRIVATE_KEY =
  "90bf9cdc2c0a308569ae01e4de3f325e4eed960ace712057f8cd370b2083096e"; // Replace with your wallet private key (keep secure!)
const UNIVERSAL_ROUTER_ADDRESS = "0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b"; // Sepolia Universal Router

// Token Constants (WETH and USDC on Sepolia)
const WETH_TOKEN = {
  address: "0x7b79995e5f793A07Bc00c21412e50Ecae098E7f9",
  decimals: 18,
  symbol: "WETH",
};
const USDC_TOKEN = {
  address: "0x94a9D9AC8a22534E3FaCa9F4e7F2E2cf85D5E4C8",
  decimals: 6,
  symbol: "USDC",
};

// Universal Router ABI (minimal for execute)
const UNIVERSAL_ROUTER_ABI = [
  {
    inputs: [
      { internalType: "bytes", name: "commands", type: "bytes" },
      { internalType: "bytes[]", name: "inputs", type: "bytes[]" },
      { internalType: "uint256", name: "deadline", type: "uint256" },
    ],
    name: "execute",
    outputs: [],
    stateMutability: "payable",
    type: "function",
  },
];

// Swap Configuration: Swap 0.1 ETH (wrapped to WETH) for USDC (exact input)
const SWAP_CONFIG = {
  poolKey: {
    currency0: WETH_TOKEN.address, // Assuming WETH < USDC by address
    currency1: USDC_TOKEN.address,
    fee: 500, // 0.05% fee tier - Ensure a pool exists with this config on Sepolia!
    tickSpacing: 10,
    hooks: "0x0000000000000000000000000000000000000000", // No hooks
  },
  zeroForOne: true, // Selling WETH (currency0) for USDC (currency1)
  amountIn: ethers.utils.parseEther("0.1").toString(), // 0.1 ETH/WETH input
  amountOutMinimum: ethers.utils
    .parseUnits("10", USDC_TOKEN.decimals)
    .toString(), // Placeholder: 10 USDC min out (adjust based on quote/slippage)
  hookData: "0x",
};

async function main() {
  // Setup provider and signer
  const provider = new ethers.providers.JsonRpcProvider(RPC_URL);
  const signer = new ethers.Wallet(PRIVATE_KEY, provider);
  console.log("Using wallet:", signer.address);

  // Check balance
  const balance = await provider.getBalance(signer.address);
  console.log("ETH Balance:", ethers.utils.formatEther(balance));

  // Setup Universal Router contract
  const universalRouter = new ethers.Contract(
    UNIVERSAL_ROUTER_ADDRESS,
    UNIVERSAL_ROUTER_ABI,
    signer
  );

  // Create planners
  const v4Planner = new V4Planner();
  const routePlanner = new RoutePlanner();

  // Set deadline (1 hour from now)
  const deadline = Math.floor(Date.now() / 1000) + 60 * 60;

  // Add actions to V4 planner
  v4Planner.addAction(Actions.SWAP_EXACT_IN_SINGLE, [SWAP_CONFIG]);
  v4Planner.addAction(Actions.SETTLE_ALL, [
    SWAP_CONFIG.poolKey.currency0,
    SWAP_CONFIG.amountIn,
  ]);
  v4Planner.addAction(Actions.TAKE_ALL, [
    SWAP_CONFIG.poolKey.currency1,
    SWAP_CONFIG.amountOutMinimum,
  ]);

  // Finalize V4 actions
  const encodedActions = v4Planner.finalize();

  // Add command to route planner
  routePlanner.addCommand(CommandType.V4_SWAP, [
    v4Planner.actions,
    v4Planner.params,
  ]);

  // Transaction options (send ETH value for wrapping)
  const txOptions = {
    value: SWAP_CONFIG.amountIn,
    gasLimit: 500000, // Estimate; adjust as needed
  };

  // Execute swap
  console.log("Executing swap...");
  const tx = await universalRouter.execute(
    routePlanner.commands,
    [encodedActions],
    deadline,
    txOptions
  );

  console.log("Transaction sent:", tx.hash);
  const receipt = await tx.wait();
  console.log("Swap completed! Transaction hash:", receipt.transactionHash);

  // Optional: Check new balances
  const newBalance = await provider.getBalance(signer.address);
  console.log("New ETH Balance:", ethers.utils.formatEther(newBalance));
  // To check USDC balance, you'd need to query the ERC20 contract
}

main().catch(console.error);
