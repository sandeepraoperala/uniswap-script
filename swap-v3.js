/**
 * Uniswap V3 Token Swap on Sepolia Testnet
 * Fake USDC (6 decimals) → WETH (18 decimals)
 * Uses ethers.js v6 + Quoter for slippage protection
 */

const { ethers, parseUnits, formatUnits } = require("ethers");

// ==================== CONFIGURATION ====================
const RPC_URL = "https://eth-sepolia.g.alchemy.com/v2/DuCwiVDUaGOhbWN_jOX5d"; // Sepolia RPC
const PRIVATE_KEY =
  "90bf9cdc2c0a308569ae01e4de3f325e4eed960ace712057f8cd370b2083096e"; // <-- CHANGE THIS!

// Token addresses (Sepolia)
const TOKEN_IN = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238"; // Fake USDC (6 decimals)
const TOKEN_OUT = "0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14"; // WETH (18 decimals)

const AMOUNT_IN_HUMAN = "100"; // 100 Fake USDC
const AMOUNT_IN = parseUnits(AMOUNT_IN_HUMAN, 6);

const SWAP_ROUTER = "0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E"; // SwapRouter02
const QUOTER = "0xEd1f6473345F45b75F8179591dd5bA1888|cf2FB3"; // QuoterV2

const POOL_FEE = 3000; // 0.3% (common tier)
const SLIPPAGE_BPS = 50; // 0.5% slippage tolerance
const DEADLINE_MINUTES = 20;

// ======================================================

// Connect provider & wallet
const provider = new ethers.JsonRpcProvider(RPC_URL);
const wallet = new ethers.Wallet(PRIVATE_KEY, provider);

// ABIs
const ERC20_ABI = [
  "function approve(address spender, uint256 amount) external returns (bool)",
  "function balanceOf(address owner) external view returns (uint256)",
  "function allowance(address owner, address spender) external view returns (uint256)",
  "function decimals() external view returns (uint8)",
];

const ROUTER_ABI = [
  "function exactInputSingle((address tokenIn, address tokenOut, uint24 fee, address recipient, uint256 amountIn, uint256 amountOutMinimum, uint160 sqrtPriceLimitX96)) external returns (uint256 amountOut)",
];

const QUOTER_ABI = [
  "function quoteExactInputSingle(address tokenIn, address tokenOut, uint24 fee, uint256 amountIn, uint160 sqrtPriceLimitX96) external view returns (uint256 amountOut)",
];

// Contracts
const tokenIn = new ethers.Contract(TOKEN_IN, ERC20_ABI, wallet);
const tokenOut = new ethers.Contract(TOKEN_OUT, ERC20_ABI, wallet);
const router = new ethers.Contract(SWAP_ROUTER, ROUTER_ABI, wallet);
const quoter = new ethers.Contract(QUOTER, QUOTER_ABI, provider);

async function main() {
  console.log("Starting Uniswap V3 Swap on Sepolia...\n");

  try {
    // 1. Check wallet balance
    const balance = await tokenIn.balanceOf(wallet.address);
    console.log(`Wallet: ${wallet.address}`);
    console.log(`USDC Balance: ${formatUnits(balance, 6)} USDC`);

    if (balance < AMOUNT_IN) {
      throw new Error(
        `Insufficient USDC. Need ${AMOUNT_IN_HUMAN}, have ${formatUnits(
          balance,
          6
        )}`
      );
    }

    // 2. Approve router if needed
    const allowance = await tokenIn.allowance(wallet.address, SWAP_ROUTER);
    if (allowance < AMOUNT_IN) {
      console.log("Approving SwapRouter to spend USDC...");
      const approveTx = await tokenIn.approve(SWAP_ROUTER, AMOUNT_IN);
      console.log(
        `Approval tx: https://sepolia.etherscan.io/tx/${approveTx.hash}`
      );
      await approveTx.wait();
      console.log("Approval confirmed.\n");
    } else {
      console.log("Already approved.\n");
    }

    // 3. Get quote
    console.log("Fetching quote from Quoter...");
    const quotedOut = await quoter.quoteExactInputSingle.staticCall(
      TOKEN_IN,
      TOKEN_OUT,
      POOL_FEE,
      AMOUNT_IN,
      0
    );

    const minOut = (quotedOut * BigInt(10000 - SLIPPAGE_BPS)) / 10000n;
    console.log(`Expected WETH: ${formatUnits(quotedOut, 18)}`);
    console.log(`Min WETH (slippage): ${formatUnits(minOut, 18)}\n`);

    // 4. Set deadline
    const deadline = Math.floor(Date.now() / 1000) + DEADLINE_MINUTES * 60;

    // 5. Execute swap
    console.log("Executing swap...");
    const swapTx = await router.exactInputSingle(
      {
        tokenIn: TOKEN_IN,
        tokenOut: TOKEN_OUT,
        fee: POOL_FEE,
        recipient: wallet.address,
        amountIn: AMOUNT_IN,
        amountOutMinimum: minOut,
        sqrtPriceLimitX96: 0,
      },
      { gasLimit: 300000 }
    );

    console.log(`Swap tx: https://sepolia.etherscan.io/tx/${swapTx.hash}`);
    const receipt = await swapTx.wait();
    console.log(`Swap confirmed in block ${receipt.blockNumber}\n`);

    // 6. Final balance
    const finalBalance = await tokenOut.balanceOf(wallet.address);
    console.log(`Final WETH Balance: ${formatUnits(finalBalance, 18)} WETH`);
  } catch (error) {
    console.error("\nSwap failed:");
    console.error(error.reason || error.message);

    if (error.code === "CALL_EXCEPTION") {
      console.error(
        "Possible causes: No pool, wrong fee tier, or insufficient liquidity."
      );
    }
  }
}

// Run
main().catch(console.error);
