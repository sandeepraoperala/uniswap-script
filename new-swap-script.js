// new-swap-script.js
// Uniswap V3 Swap: WETH -> USDC on Sepolia using SwapRouter02
// - Uses canonical WETH/USDC addresses from Uniswap/QuickNode docs
// - Correct SwapRouter02 ABI (NO deadline in ExactInputSingleParams)
// - Limited allowance (only amountIn)
// - Prints balances before/after

const { ethers } = require("ethers");

// ---------- CONFIG ----------

const RPC_URL = "https://eth-sepolia.g.alchemy.com/v2/DuCwiVDUaGOhbWN_jOX5d"; // Sepolia RPC
const PRIVATE_KEY =
  "90bf9cdc2c0a308569ae01e4de3f325e4eed960ace712057f8cd370b2083096e"; // <-- CHANGE THIS!

// Uniswap v3 core addresses on Sepolia
const FACTORY_V3 = "0x0227628f3F023bb0B980b67D528571c95c6DaC1c";
const SWAP_ROUTER_V3 = "0x3bFA4769FB09eefC5a80d6E87c3B9C650f7Ae48E";

// Canonical Sepolia WETH & USDC (as per QuickNode guide)
const WETH = "0x7b79995e5f793A07Bc00c21412e50Ecae098E7f9";
const USDC = "0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238";

// 0.3% pool
const FEE_TIER = 3000;

// ---------- ABIs ----------

// Basic ERC20
const ERC20_ABI = [
  "function balanceOf(address account) external view returns (uint256)",
  "function decimals() external view returns (uint8)",
  "function allowance(address owner, address spender) external view returns (uint256)",
  "function approve(address spender, uint256 amount) external returns (bool)",
];

// Uniswap v3 Factory
const FACTORY_V3_ABI = [
  "function getPool(address tokenA, address tokenB, uint24 fee) external view returns (address pool)",
];

// SwapRouter02 exactInputSingle (NO DEADLINE)
const SWAP_ROUTER_ABI = [
  "function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96) params) external payable returns (uint256 amountOut)",
];

async function main() {
  const provider = new ethers.providers.JsonRpcProvider(RPC_URL);
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  console.log("Wallet:", wallet.address);

  const weth = new ethers.Contract(WETH, ERC20_ABI, provider);
  const usdc = new ethers.Contract(USDC, ERC20_ABI, provider);

  const wethDecimals = await weth.decimals();
  const usdcDecimals = await usdc.decimals();

  // How much WETH to swap (0.05)
  const amountIn = ethers.utils.parseUnits("0.05", wethDecimals);

  // ---- 1) Balances before ----
  const beforeWeth = await weth.balanceOf(wallet.address);
  const beforeUsdc = await usdc.balanceOf(wallet.address);

  console.log(
    "Before WETH:",
    ethers.utils.formatUnits(beforeWeth, wethDecimals)
  );
  console.log(
    "Before USDC:",
    ethers.utils.formatUnits(beforeUsdc, usdcDecimals)
  );

  if (beforeWeth.lt(amountIn)) {
    throw new Error("Not enough canonical WETH (0xfff9...) for this swap.");
  }

  // ---- 2) Verify pool exists ----
  const factory = new ethers.Contract(FACTORY_V3, FACTORY_V3_ABI, provider);
  const poolAddress = await factory.getPool(WETH, USDC, FEE_TIER);

  if (poolAddress === ethers.constants.AddressZero) {
    throw new Error(
      "No Uniswap V3 pool found for canonical WETH/USDC @ 0.3% on Sepolia."
    );
  }
  console.log("Uniswap v3 pool (WETH/USDC, 0.3%):", poolAddress);

  // ---- 3) Approve SwapRouter02 to spend WETH (LIMITED to amountIn) ----
  const wethWithSigner = weth.connect(wallet);
  const currentAllowance = await weth.allowance(wallet.address, SWAP_ROUTER_V3);

  console.log(
    "Current WETH -> SwapRouter allowance:",
    ethers.utils.formatUnits(currentAllowance, wethDecimals)
  );

  if (currentAllowance.lt(amountIn)) {
    console.log(
      "Approving WETH -> SwapRouter for amountIn:",
      ethers.utils.formatUnits(amountIn, wethDecimals)
    );
    const approveTx = await wethWithSigner.approve(SWAP_ROUTER_V3, amountIn);
    console.log("Approve tx sent:", approveTx.hash);
    await approveTx.wait();
    console.log("Approve confirmed.");
  } else {
    console.log("Existing allowance sufficient, no new approve needed.");
  }

  // ---- 4) Build router + params ----
  const router = new ethers.Contract(SWAP_ROUTER_V3, SWAP_ROUTER_ABI, wallet);

  // For testnet we can be lazy and set amountOutMinimum = 0
  // (On mainnet you MUST set a real min via Quoter + slippage)
  const params = {
    tokenIn: WETH,
    tokenOut: USDC,
    fee: FEE_TIER,
    recipient: wallet.address,
    amountIn: amountIn,
    amountOutMinimum: 0,
    sqrtPriceLimitX96: 0,
  };

  console.log(
    "Swapping",
    ethers.utils.formatUnits(amountIn, wethDecimals),
    "WETH -> USDC via v3 SwapRouter02..."
  );

  // ---- 4a) Optional pre-flight simulation (catch revert reason before sending) ----
  try {
    const simOut = await router.callStatic.exactInputSingle(params, {
      value: 0,
    });
    console.log(
      "Static call OK. Simulated USDC out:",
      ethers.utils.formatUnits(simOut, usdcDecimals)
    );
  } catch (err) {
    console.error(
      "Static simulation of exactInputSingle reverted. Reason:",
      err.message || err
    );
    throw new Error(
      "Swap would revert on-chain (likely not enough liquidity or wrong token)."
    );
  }

  // ---- 5) Execute swap ----
  let tx;
  try {
    tx = await router.exactInputSingle(params, {
      gasLimit: 500000,
    });
    console.log("Swap tx sent:", tx.hash);
  } catch (err) {
    console.error("Swap tx failed to send:", err);
    throw err;
  }

  const receipt = await tx.wait();
  console.log("Swap tx mined. Status:", receipt.status);

  // ---- 6) Balances after ----
  const afterWeth = await weth.balanceOf(wallet.address);
  const afterUsdc = await usdc.balanceOf(wallet.address);

  console.log("After WETH:", ethers.utils.formatUnits(afterWeth, wethDecimals));
  console.log("After USDC:", ethers.utils.formatUnits(afterUsdc, usdcDecimals));

  console.log(
    "WETH delta:",
    ethers.utils.formatUnits(beforeWeth.sub(afterWeth), wethDecimals)
  );
  console.log(
    "USDC delta:",
    ethers.utils.formatUnits(afterUsdc.sub(beforeUsdc), usdcDecimals)
  );
}

main().catch((err) => {
  console.error("Failed:", err && err.message ? err.message : err);
  process.exit(1);
});
