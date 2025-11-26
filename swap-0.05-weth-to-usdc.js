// debug-swap.js
const { ethers } = require("ethers");
const { Actions, V4Planner } = require("@uniswap/v4-sdk");
const { CommandType, RoutePlanner } = require("@uniswap/universal-router-sdk");

const RPC_URL = "https://eth-sepolia.g.alchemy.com/v2/DuCwiVDUaGOhbWN_jOX5d";
const PRIVATE_KEY =
  "90bf9cdc2c0a308569ae01e4de3f325e4eed960ace712057f8cd370b2083096e";
const UNIVERSAL_ROUTER = "0x3A9D48AB9751398BbFa63ad67599Bb04e4BdF98b";
const PERMIT2 = "0x000000000022D473030F116dDEE9F6B43aC78BA3";

const WETH = "0x7b79995e5f793A07Bc00c21412e50Ecae098E7f9";
const USDC = "0x94a9d9ac8a22534e3faca9f4e7f2e2cf85d5e4c8";

const POOL_KEY = {
  currency0: WETH,
  currency1: USDC,
  fee: 3000,
  tickSpacing: 60,
  hooks: "0x0000000000000000000000000000000000000000",
};

const ERC20_ABI = [
  "function approve(address spender, uint256 amount) external returns (bool)",
  "function balanceOf(address account) external view returns (uint256)",
  "function decimals() view returns (uint8)",
];

const PERMIT2_ABI = [
  "function approve(address token, address spender, uint160 amount, uint48 expiration) external",
  "function allowance(address owner, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
];

const ROUTER_ABI = [
  "function execute(bytes commands, bytes[] inputs, uint256 deadline) payable",
];

async function main() {
  const provider = new ethers.providers.JsonRpcProvider(RPC_URL);
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  console.log("Wallet:", wallet.address);

  const wethRead = new ethers.Contract(WETH, ERC20_ABI, provider);
  const usdcRead = new ethers.Contract(USDC, ERC20_ABI, provider);

  const wethDecimals = 18; // usually 18, but you can check: await wethRead.decimals()
  const usdcDecimals = 6; // often 6 for USDC on many chains

  // amountIn
  const amountIn = ethers.utils.parseUnits("0.05", wethDecimals);

  // balances before
  const beforeWeth = await wethRead.balanceOf(wallet.address);
  const beforeUsdc = await usdcRead.balanceOf(wallet.address);
  console.log(
    "Before WETH:",
    ethers.utils.formatUnits(beforeWeth, wethDecimals)
  );
  console.log(
    "Before USDC:",
    ethers.utils.formatUnits(beforeUsdc, usdcDecimals)
  );

  if (beforeWeth.lt(amountIn)) throw new Error("Not enough WETH");

  // Approve Permit2 (if needed)
  const permit2 = new ethers.Contract(PERMIT2, PERMIT2_ABI, wallet);
  // NOTE: permit2.allowance returns a tuple -> handle array indexing
  const rawAllowance = await permit2.allowance(
    wallet.address,
    WETH,
    UNIVERSAL_ROUTER
  );
  console.log("Raw Permit2.allowance return:", rawAllowance);
  // read amount as first element (BigNumber)
  const allowanceAmount =
    rawAllowance && rawAllowance[0]
      ? ethers.BigNumber.from(rawAllowance[0].toString())
      : ethers.BigNumber.from(0);
  console.log("Permit2 allowance amount (parsed):", allowanceAmount.toString());

  if (allowanceAmount.lt(amountIn)) {
    console.log("Approving WETH -> Permit2 (ERC20 approve)...");
    const wethWrite = new ethers.Contract(WETH, ERC20_ABI, wallet);
    const tx1 = await wethWrite.approve(PERMIT2, ethers.constants.MaxUint256);
    await tx1.wait();
    console.log("ERC20 approve tx done:", tx1.hash);

    const MAX_UINT160 = ethers.BigNumber.from(
      "0xFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF"
    );
    const expiration = Math.floor(Date.now() / 1000) + 60 * 60 * 24 * 365;
    console.log("Approving Permit2 allowance to Router...");
    const tx2 = await permit2.approve(
      WETH,
      UNIVERSAL_ROUTER,
      MAX_UINT160,
      expiration
    );
    await tx2.wait();
    console.log("Permit2 approve tx done:", tx2.hash);
  } else {
    console.log("Existing Permit2 allowance sufficient.");
  }

  // Build V4 swap
  const v4 = new V4Planner();
  const route = new RoutePlanner();

  // exact-in single swap (same pool key)
  v4.addAction(Actions.SWAP_EXACT_IN_SINGLE, [
    {
      poolKey: POOL_KEY,
      zeroForOne: true,
      amountIn: amountIn.toString(),
      // set a tiny minimum or calculate via quoter:
      amountOutMinimum: "0", // <-- temporarily, but see note below to set a slippage-based min
      hookData: "0x",
    },
  ]);

  v4.addAction(Actions.SETTLE_ALL, [WETH, amountIn.toString()]);
  v4.addAction(Actions.TAKE_ALL, [USDC, "0"]);

  const encoded = v4.finalize();
  route.addCommand(CommandType.V4_SWAP, [v4.actions, v4.params]);

  // DEBUG: print route commands/details (not super human friendly but helps)
  console.log("Route commands:", JSON.stringify(route.commands));

  // Execute
  const router = new ethers.Contract(UNIVERSAL_ROUTER, ROUTER_ABI, wallet);
  const deadline = Math.floor(Date.now() / 1000) + 1800;

  console.log("Swapping 0.05 WETH → USDC (DEBUG mode)...");
  let tx;
  try {
    tx = await router.execute(route.commands, [encoded], deadline, {
      gasLimit: 900000,
    });
    console.log("Sent tx:", tx.hash);
  } catch (err) {
    console.error("router.execute() send failed:", err);
    throw err;
  }

  console.log("Waiting for receipt...");
  const receipt = await tx.wait();
  console.log("Receipt status:", receipt.status); // 1 = success, 0 = revert
  console.log("Receipt logs length:", receipt.logs.length);
  console.log("Receipt gasUsed:", receipt.gasUsed.toString());
  console.log("Full receipt:", receipt);

  // Balances after
  const afterWeth = await wethRead.balanceOf(wallet.address);
  const afterUsdc = await usdcRead.balanceOf(wallet.address);
  console.log("After WETH:", ethers.utils.formatUnits(afterWeth, wethDecimals));
  console.log("After USDC:", ethers.utils.formatUnits(afterUsdc, usdcDecimals));
  console.log(
    "WETH delta (before-after):",
    ethers.utils.formatUnits(beforeWeth.sub(afterWeth), wethDecimals)
  );
  console.log(
    "USDC delta (after-before):",
    ethers.utils.formatUnits(afterUsdc.sub(beforeUsdc), usdcDecimals)
  );

  if (receipt.status === 0) {
    console.warn(
      "Transaction reverted (status 0). Check logs / events on Etherscan for more info."
    );
  } else {
    console.log(
      "Transaction succeeded. If USDC delta is 0, either the swap resulted in 0 output or tokens were routed elsewhere."
    );
  }
}

main().catch((err) => {
  console.error("Failed:", err && err.message ? err.message : err);
  process.exit(1);
});
