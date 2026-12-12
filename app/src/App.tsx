import { useMemo, useState } from 'react';
import {
  useAccount,
  useChainId,
  useConnect,
  useDisconnect,
  useReadContract,
  useSignMessage,
  useSwitchChain,
  useWriteContract,
} from 'wagmi';
import { isAddress, maxUint256 } from 'viem';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Lock,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
} from 'lucide-react';
import { ERC20_ABI, KITHKEY_ALLOWANCE_ABI } from './abi';

type Tab = 'home' | 'plan' | 'recipient';
type Mode = 'allowance' | 'safe';
type Lang = 'ko' | 'en';

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000' as `0x${string}`;
const TARGET_CHAIN_ID = Number(import.meta.env.VITE_CHAIN_ID || 8453);
const CONTRACT_ADDRESS = (import.meta.env.VITE_ALLOWANCE_CONTRACT || ZERO_ADDRESS) as `0x${string}`;
const WORKER_URL = (import.meta.env.VITE_WORKER_URL || '').replace(/\/$/, '');

const BASE_TOKENS = [
  { symbol: 'USDC', name: 'USD Coin', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' as `0x${string}` },
  { symbol: 'WETH', name: 'Wrapped Ether', address: '0x4200000000000000000000000000000000000006' as `0x${string}` },
  { symbol: 'cbBTC', name: 'Coinbase Wrapped BTC', address: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf' as `0x${string}` },
];

const STATUS_LABELS: Record<number, { ko: string; en: string; tone: string }> = {
  0: { ko: '미설정', en: 'Inactive', tone: 'bg-slate-100 text-slate-700 border-slate-200' },
  1: { ko: '안전하게 보호 중', en: 'Protected & Active', tone: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  2: { ko: '확인 기한 만료 (수령인 신청 가능)', en: 'Expired (Claimable)', tone: 'bg-amber-50 text-amber-800 border-amber-200' },
  3: { ko: '7일 이의제기 기간 진행 중', en: '7-Day Challenge Active', tone: 'bg-amber-100 text-amber-900 border-amber-300' },
  4: { ko: '인계 실행 가능 (7일 경과)', en: 'Ready to Execute', tone: 'bg-slate-900 text-white border-slate-900' },
};

function formatDays(seconds: bigint): string {
  const days = Math.ceil(Number(seconds) / 86400);
  return `${days}`;
}

function TokenAllowanceRow({
  token,
  owner,
  spender,
  checked,
  contractConfigured,
  onToggle,
  onApprove,
}: {
  token: { symbol: string; name: string; address: `0x${string}` };
  owner?: `0x${string}`;
  spender: `0x${string}`;
  checked: boolean;
  contractConfigured: boolean;
  onToggle: () => void;
  onApprove: () => void;
}) {
  const { data: currentAllowance } = useReadContract({
    address: token.address,
    abi: ERC20_ABI,
    functionName: 'allowance',
    args: owner ? [owner, spender] : undefined,
    query: { enabled: Boolean(owner && contractConfigured && checked) },
  });

  const isApproved = typeof currentAllowance === 'bigint' && currentAllowance > 0n;

  return (
    <div className="flex items-center justify-between p-3 rounded-xl border border-slate-200 gap-3">
      <label className="flex items-center gap-2.5 cursor-pointer flex-1">
        <input type="checkbox" checked={checked} onChange={onToggle} />
        <span className="text-sm font-semibold">{token.symbol}</span>
        <span className="text-xs text-slate-500">{token.name}</span>
      </label>
      {checked && (
        <div className="flex items-center gap-2">
          {isApproved ? (
            <span className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
              승인 완료
            </span>
          ) : (
            <button
              type="button"
              onClick={onApprove}
              className="px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-200"
            >
              승인 필요 (Approve)
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function App() {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const { switchChain } = useSwitchChain();
  const { connect, connectors } = useConnect();
  const { disconnect } = useDisconnect();
  const { writeContract, isPending } = useWriteContract();
  const { signMessageAsync } = useSignMessage();

  const [lang, setLang] = useState<Lang>('ko');
  const [tab, setTab] = useState<Tab>('home');
  const [mode, setMode] = useState<Mode>('allowance');
  const [intervalDays, setIntervalDays] = useState<number>(90);
  const [recipient, setRecipient] = useState<string>('');
  const [selectedTokens, setSelectedTokens] = useState<`0x${string}`[]>([BASE_TOKENS[0].address]);
  const [consentChecked, setConsentChecked] = useState<boolean>(false);
  const [lookupOwner, setLookupOwner] = useState<string>('');
  const [notifyEmail, setNotifyEmail] = useState<string>('');
  const [notifyTelegram, setNotifyTelegram] = useState<string>('');
  const [notice, setNotice] = useState<string>('');

  const contractConfigured = CONTRACT_ADDRESS !== ZERO_ADDRESS;

  const { data: myStatusRaw } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: KITHKEY_ALLOWANCE_ABI,
    functionName: 'getPlanStatus',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address && contractConfigured) },
  });

  const { data: mySecondsLeft } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: KITHKEY_ALLOWANCE_ABI,
    functionName: 'timeUntilDeadline',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address && contractConfigured) },
  });

  const { data: myPlan } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: KITHKEY_ALLOWANCE_ABI,
    functionName: 'getPlan',
    args: address ? [address] : undefined,
    query: { enabled: Boolean(address && contractConfigured) },
  });

  const validLookup = isAddress(lookupOwner);
  const { data: lookupStatusRaw } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: KITHKEY_ALLOWANCE_ABI,
    functionName: 'getPlanStatus',
    args: validLookup ? [lookupOwner as `0x${string}`] : undefined,
    query: { enabled: Boolean(validLookup && contractConfigured) },
  });

  const { data: lookupPlan } = useReadContract({
    address: CONTRACT_ADDRESS,
    abi: KITHKEY_ALLOWANCE_ABI,
    functionName: 'getPlan',
    args: validLookup ? [lookupOwner as `0x${string}`] : undefined,
    query: { enabled: Boolean(validLookup && contractConfigured) },
  });

  const myStatus = Number(myStatusRaw ?? 0);
  const lookupStatus = Number(lookupStatusRaw ?? 0);

  const challengeRemainingDays = useMemo(() => {
    if (!lookupPlan) return null;
    const claimFiledAt = Number(lookupPlan[3]);
    if (!claimFiledAt) return null;
    const unlockAt = claimFiledAt + 7 * 86400;
    const nowSec = Math.floor(Date.now() / 1000);
    return Math.max(0, Math.ceil((unlockAt - nowSec) / 86400));
  }, [lookupPlan]);

  const toggleToken = (tokenAddr: `0x${string}`) => {
    setSelectedTokens((prev) =>
      prev.includes(tokenAddr) ? prev.filter((t) => t !== tokenAddr) : [...prev, tokenAddr],
    );
  };

  const handleApproveToken = (tokenAddr: `0x${string}`, symbol: string) => {
    if (!isConnected || !contractConfigured) {
      setNotice(lang === 'ko' ? '지갑 연결 및 배포 컨트랙트 주소를 먼저 설정해 주세요.' : 'Connect wallet and configure contract address first.');
      return;
    }
    writeContract(
      {
        address: tokenAddr,
        abi: ERC20_ABI,
        functionName: 'approve',
        args: [CONTRACT_ADDRESS, maxUint256],
      },
      {
        onSuccess: () => setNotice(`${symbol} 비상 인계 권한 승인 트랜잭션이 전송되었습니다.`),
        onError: (err) => setNotice(err.message.slice(0, 140)),
      },
    );
  };

  const handleCheckIn = () => {
    if (!isConnected || !contractConfigured) {
      setNotice(lang === 'ko' ? '지갑 연결 및 배포 컨트랙트 주소를 확인해 주세요.' : 'Connect wallet and configure contract address.');
      return;
    }
    writeContract(
      { address: CONTRACT_ADDRESS, abi: KITHKEY_ALLOWANCE_ABI, functionName: 'checkIn' },
      {
        onSuccess: () => setNotice('기한 연장 트랜잭션이 전송되었습니다.'),
        onError: (err) => setNotice(err.message.slice(0, 140)),
      },
    );
  };

  const handleCancelPlan = () => {
    if (!isConnected || !contractConfigured) return;
    writeContract(
      { address: CONTRACT_ADDRESS, abi: KITHKEY_ALLOWANCE_ABI, functionName: 'cancelPlan' },
      {
        onSuccess: () => setNotice('비상 인계 플랜 해제 트랜잭션이 전송되었습니다.'),
        onError: (err) => setNotice(err.message.slice(0, 140)),
      },
    );
  };

  const handleConfigure = () => {
    if (!isAddress(recipient)) {
      setNotice('올바른 42자리 지정 수령인 주소를 입력해 주세요.');
      return;
    }
    if (selectedTokens.length === 0) {
      setNotice('최소 1개 이상의 자산을 선택해 주세요.');
      return;
    }
    if (!consentChecked) {
      setNotice('비상 인계 규칙 확인에 동의해 주세요.');
      return;
    }
    writeContract(
      {
        address: CONTRACT_ADDRESS,
        abi: KITHKEY_ALLOWANCE_ABI,
        functionName: 'configurePlan',
        args: [recipient as `0x${string}`, BigInt(intervalDays * 86400), selectedTokens],
      },
      {
        onSuccess: () => setNotice('비상 인계 플랜 설정이 전송되었습니다.'),
        onError: (err) => setNotice(err.message.slice(0, 140)),
      },
    );
  };

  const handleFileClaim = () => {
    if (!validLookup || !contractConfigured) return;
    writeContract(
      {
        address: CONTRACT_ADDRESS,
        abi: KITHKEY_ALLOWANCE_ABI,
        functionName: 'fileClaim',
        args: [lookupOwner as `0x${string}`],
      },
      {
        onSuccess: () => setNotice('인계 신청이 전송되었습니다. 7일 이의제기 기간이 시작됩니다.'),
        onError: (err) => setNotice(err.message.slice(0, 140)),
      },
    );
  };

  const handleExecuteHandover = () => {
    if (!validLookup || !contractConfigured) return;
    writeContract(
      {
        address: CONTRACT_ADDRESS,
        abi: KITHKEY_ALLOWANCE_ABI,
        functionName: 'executeHandover',
        args: [lookupOwner as `0x${string}`],
      },
      {
        onSuccess: () => setNotice('최종 인계 실행 트랜잭션이 전송되었습니다.'),
        onError: (err) => setNotice(err.message.slice(0, 140)),
      },
    );
  };

  const handleRegisterAlerts = async () => {
    if (!address || !WORKER_URL) {
      setNotice('지갑을 연결하고 VITE_WORKER_URL을 설정해 주세요.');
      return;
    }
    try {
      const nonceRes = await fetch(`${WORKER_URL}/api/auth/nonce`);
      const { nonce } = (await nonceRes.json()) as { nonce: string };
      const message = `KithKey Notification Sign-In\nAddress: ${address}\nNonce: ${nonce}`;
      const signature = await signMessageAsync({ message });
      const verifyRes = await fetch(`${WORKER_URL}/api/auth/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ address, message, signature, nonce }),
      });
      const verifyData = (await verifyRes.json()) as { token?: string; error?: string };
      if (!verifyData.token) throw new Error(verifyData.error || 'SIWE verification failed');

      const saveRes = await fetch(`${WORKER_URL}/api/watchers`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${verifyData.token}`,
        },
        body: JSON.stringify({
          mode,
          contractAddress: CONTRACT_ADDRESS,
          notifyEmail,
          notifyTelegram,
        }),
      });
      if (!saveRes.ok) throw new Error('Failed to save watcher settings');
      setNotice('SIWE 서명 인증 및 만료·신청 알림 등록이 완료되었습니다.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '알림 등록에 실패했습니다.');
    }
  };

  const statusMeta = STATUS_LABELS[myStatus] || STATUS_LABELS[0];

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-20 bg-white/90 backdrop-blur border-b border-slate-200">
        <div className="max-w-3xl mx-auto px-4 h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <span className="font-semibold text-slate-900">KithKey</span>
            <span className="hidden sm:inline text-xs text-slate-500 border-l border-slate-200 pl-2">
              {lang === 'ko' ? '비수탁 디지털 자산 안전망' : 'Non-custodial Asset Continuity'}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang(lang === 'ko' ? 'en' : 'ko')}
              className="px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 border border-slate-200 hover:bg-slate-50"
            >
              {lang === 'ko' ? 'EN' : '한국어'}
            </button>
            {isConnected ? (
              <button
                type="button"
                onClick={() => disconnect()}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 font-mono"
              >
                {address?.slice(0, 6)}...{address?.slice(-4)}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => connectors[0] && connect({ connector: connectors[0] })}
                className="px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800"
              >
                {lang === 'ko' ? '지갑 연결' : 'Connect Wallet'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 py-6 space-y-5">
        <nav className="bg-slate-200/70 p-1 rounded-xl grid grid-cols-3 gap-1">
          {([
            ['home', lang === 'ko' ? '홈 · 상태' : 'Home', ShieldCheck],
            ['plan', lang === 'ko' ? '비상 인계 설정' : 'Setup Plan', SlidersHorizontal],
            ['recipient', lang === 'ko' ? '지정 수령인' : 'Recipient', UserCheck],
          ] as const).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`py-2.5 px-3 rounded-lg text-sm font-medium flex items-center justify-center gap-2 transition ${
                tab === id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="px-4 py-3 rounded-xl bg-white border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
          <Lock className="w-4 h-4 text-emerald-700 shrink-0" />
          <span>
            {lang === 'ko'
              ? '자산은 외부 금고로 이동하지 않고 내 지갑에 그대로 보관됩니다. 성과보수는 0%이며 법적 유언장을 대체하지 않습니다.'
              : 'Assets stay in your own wallet with 0% performance fees. Timer expiry is not a legal will.'}
          </span>
        </div>

        {isConnected && chainId !== TARGET_CHAIN_ID && (
          <div className="px-4 py-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between gap-3 text-xs text-amber-900">
            <span>현재 지갑이 대상 Base 네트워크(Chain ID {TARGET_CHAIN_ID})가 아닙니다.</span>
            <button
              type="button"
              onClick={() => switchChain({ chainId: TARGET_CHAIN_ID })}
              className="px-3 py-1.5 rounded-lg bg-amber-900 text-white font-semibold shrink-0"
            >
              Base로 전환
            </button>
          </div>
        )}

        {notice && (
          <div className="px-4 py-3 rounded-xl bg-slate-900 text-white text-xs font-medium">
            {notice}
          </div>
        )}

        {tab === 'home' && (
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1.5">
                <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${statusMeta.tone}`}>
                  {lang === 'ko' ? statusMeta.ko : statusMeta.en}
                </span>
                <h1 className="text-2xl font-semibold text-slate-900 pt-1 tabular">
                  {mySecondsLeft !== undefined && myStatus === 1
                    ? lang === 'ko'
                      ? `다음 확인까지 ${formatDays(mySecondsLeft)}일 남음`
                      : `${formatDays(mySecondsLeft)} days remaining`
                    : lang === 'ko'
                      ? `기본 확인 주기: ${intervalDays}일`
                      : `Check-in cycle: ${intervalDays} days`}
                </h1>
                <p className="text-sm text-slate-500">
                  {myPlan && myPlan[4]
                    ? `지정 수령인: ${myPlan[0]}`
                    : '기한 내 한 번만 서명하면 타이머가 초기화되며 진행 중인 인계 신청도 즉시 취소됩니다.'}
                </p>
              </div>
            </div>

            {myStatus === 3 && (
              <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-3 text-xs text-amber-900">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <span>지정 수령인의 인계 신청이 접수되었습니다. 지금 기한을 연장하면 즉시 취소됩니다.</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                disabled={isPending}
                onClick={handleCheckIn}
                className="flex-1 py-3 px-5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{lang === 'ko' ? '기한 연장하기 (Check in)' : 'Check In Now'}</span>
              </button>
              <button
                type="button"
                onClick={() => setTab('plan')}
                className="py-3 px-5 rounded-xl bg-white border border-slate-300 text-slate-900 text-sm font-medium hover:bg-slate-50"
              >
                {lang === 'ko' ? '플랜 설정' : 'Configure Plan'}
              </button>
              {myStatus > 0 && (
                <button
                  type="button"
                  onClick={handleCancelPlan}
                  className="py-3 px-4 rounded-xl bg-white border border-red-200 text-red-700 text-sm font-medium hover:bg-red-50"
                >
                  해제
                </button>
              )}
            </div>
          </section>
        )}

        {tab === 'plan' && (
          <div className="space-y-5">
            <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setMode('allowance')}
                  className={`p-4 rounded-xl text-left border ${
                    mode === 'allowance' ? 'border-2 border-slate-900 bg-slate-50' : 'border-slate-200'
                  }`}
                >
                  <div className="text-sm font-semibold">Base 지갑 권한 위임</div>
                  <p className="text-xs text-slate-500 mt-1">일반 지갑용 ERC-20 Allowance + 7일 타임락</p>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('safe')}
                  className={`p-4 rounded-xl text-left border ${
                    mode === 'safe' ? 'border-2 border-slate-900 bg-slate-50' : 'border-slate-200'
                  }`}
                >
                  <div className="text-sm font-semibold">Safe 멀티시그 모듈</div>
                  <p className="text-xs text-slate-500 mt-1">Safe Guard+Module 자동 갱신 및 소유권 인계</p>
                </button>
              </div>

              {mode === 'safe' && (
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs text-slate-600">
                  <div className="font-semibold text-slate-900">Safe 멀티시그 연결 순서</div>
                  <p>1. <code className="font-mono">script/DeploySafeModule.s.sol</code>로 내 Safe 전용 모듈을 배포합니다.</p>
                  <p>2. Safe 트랜잭션으로 <code className="font-mono">enableModule(module)</code>과 <code className="font-mono">setGuard(module)</code>를 승인합니다.</p>
                  <p>3. 이후 평소 Safe 서명만으로 활동 타이머가 자동 갱신됩니다.</p>
                </div>
              )}

              {mode === 'allowance' && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700">1. 대상 자산 선택 및 권한 승인 (지갑 잔액 유지)</div>
                  <p className="text-xs text-slate-500">
                    네이티브 ETH는 ERC-20 권한 위임이 불가능하므로 WETH로 보관하거나 Safe 멀티시그 모드를 사용해 주세요.
                  </p>
                  {BASE_TOKENS.map((t) => (
                    <TokenAllowanceRow
                      key={t.address}
                      token={t}
                      owner={address}
                      spender={CONTRACT_ADDRESS}
                      checked={selectedTokens.includes(t.address)}
                      contractConfigured={contractConfigured}
                      onToggle={() => toggleToken(t.address)}
                      onApprove={() => handleApproveToken(t.address, t.symbol)}
                    />
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">2. 지정 수령인 주소 (Trusted Contact)</label>
                <input
                  type="text"
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                  placeholder="0x..."
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono"
                />
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700">3. 확인 주기</div>
                <div className="grid grid-cols-4 gap-2">
                  {[30, 90, 180, 365].map((days) => (
                    <button
                      key={days}
                      type="button"
                      onClick={() => setIntervalDays(days)}
                      className={`py-2 rounded-xl text-sm font-medium tabular ${
                        intervalDays === days
                          ? 'bg-slate-900 text-white'
                          : 'border border-slate-200 text-slate-700'
                      }`}
                    >
                      {days}일
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  타이머 만료는 사망 확인이나 법적 유언장이 아니며, 기간 내 갱신하지 않으면 지정 수령인의 신청과 7일 이의제기 기간을 거쳐 권한이 인계됨을 확인했습니다.
                </span>
              </label>

              <button
                type="button"
                disabled={!consentChecked || isPending}
                onClick={handleConfigure}
                className="w-full py-3 rounded-xl bg-slate-900 text-white text-sm font-semibold disabled:opacity-45"
              >
                지갑에서 플랜 승인하기
              </button>
            </section>

            <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-slate-700" />
                <h2 className="text-sm font-semibold text-slate-900">만료 · 인계 신청 알림 등록 (SIWE 서명 인증)</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="email"
                  value={notifyEmail}
                  onChange={(e) => setNotifyEmail(e.target.value)}
                  placeholder="알림 받을 이메일"
                  className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
                <input
                  type="text"
                  value={notifyTelegram}
                  onChange={(e) => setNotifyTelegram(e.target.value)}
                  placeholder="Telegram Chat ID (선택)"
                  className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <button
                type="button"
                onClick={handleRegisterAlerts}
                className="px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-900 text-xs font-semibold hover:bg-slate-50"
              >
                지갑 서명으로 알림 저장
              </button>
            </section>
          </div>
        )}

        {tab === 'recipient' && (
          <section className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">지정 수령인 조회 및 인계 신청</h2>
              <p className="text-xs text-slate-500 mt-1">소유자 지갑 주소를 입력하면 현재 온체인 상태와 7일 검토 카운트다운을 확인할 수 있습니다.</p>
            </div>
            <input
              type="text"
              value={lookupOwner}
              onChange={(e) => setLookupOwner(e.target.value.trim())}
              placeholder="소유자 지갑 주소 (0x...)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-mono"
            />
            {validLookup && (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">온체인 상태</span>
                  <span className="font-semibold text-slate-900">{STATUS_LABELS[lookupStatus]?.ko}</span>
                </div>
                {challengeRemainingDays !== null && lookupStatus === 3 && (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">7일 검토 남은 기간</span>
                    <span className="font-semibold text-amber-800 tabular">{challengeRemainingDays}일</span>
                  </div>
                )}
                <div className="flex flex-col sm:flex-row gap-2 pt-2">
                  <button
                    type="button"
                    disabled={lookupStatus !== 2 || isPending}
                    onClick={handleFileClaim}
                    className="flex-1 py-2.5 rounded-xl bg-slate-900 text-white font-semibold disabled:opacity-40"
                  >
                    인계 신청 (7일 대기 시작)
                  </button>
                  <button
                    type="button"
                    disabled={lookupStatus !== 4 || isPending}
                    onClick={handleExecuteHandover}
                    className="flex-1 py-2.5 rounded-xl bg-emerald-700 text-white font-semibold disabled:opacity-40 flex items-center justify-center gap-1.5"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>최종 인계 실행</span>
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
      </main>
      <footer className="max-w-3xl w-full mx-auto px-4 py-6 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-400">
        <span>KithKey · Non-custodial Continuity on Base &amp; Safe</span>
        <div className="flex items-center gap-4">
          <a href="/terms.html" className="hover:text-slate-700">이용약관</a>
          <a href="/privacy.html" className="hover:text-slate-700">개인정보처리방침</a>
        </div>
      </footer>
    </div>
  );
}
