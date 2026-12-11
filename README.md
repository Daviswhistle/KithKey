# KithKey — Non-Custodial Digital Asset Continuity

**KithKey**는 자산을 외부 금고나 DeFi 전략에 예치하지 않고 내 지갑에 그대로 보관한 채, 비상 시 지정 수령인(Trusted Contact)에게 자산 권한을 안전하게 인계하는 비수탁 온체인 안전망입니다.

- **자산 이동 0원 (Zero Custody):** 자산은 소유자 지갑(또는 Safe)에 그대로 유지됩니다.
- **업그레이드 불가 불변 컨트랙트:** 개발자는 수령인을 변경하거나 자산을 인출할 수 없습니다.
- **7일 이의제기 기간 (Challenge Window):** 확인 기한이 만료되어 지정 수령인이 인계를 신청해도 최소 7일간 대기하며, 소유자가 기한을 연장하면 신청이 즉시 취소됩니다.
- **성과보수 0%:** 자산 운용을 하지 않으며, 오프체인 다중 알림(이메일·텔레그램)과 자동 실행 워처만 선택형 유틸리티로 제공합니다.

> **안내:** 타이머 만료는 사망 확인이나 법적 유언장을 대체하지 않습니다.

## 저장소 구조 (Monorepo)

```text
kithkey/
├── contracts/
│   ├── allowance/   # 1차 메인: Base 일반 지갑용 ERC-20 권한 위임 + 7일 타임락
│   └── safe/        # 2차 고액 보관용: Safe Guard + Module 소유권 인계
├── test/            # Foundry 컨트랙트 단위 테스트 및 모의 객체
├── script/          # Base Mainnet / Sepolia 배포 스크립트
├── app/             # React + Vite + Wagmi v2 + Farcaster Mini App 프론트엔드
├── worker/          # Cloudflare Workers + D1 (SIWE 인증 · 이메일/텔레그램 알림 · RPC 워처)
└── .github/         # CI 워크플로우
```

## 빠른 시작

### 1. 스마트 컨트랙트 (Foundry)

```bash
forge install foundry-rs/forge-std --no-commit
forge test -vvv
```

### 2. 프론트엔드 (React + Wagmi + Tailwind)

```bash
cd app
cp .env.example .env
npm install
npm run dev
```

### 3. 알림 워처 (Cloudflare Workers + D1)

```bash
cd worker
npm install
npm test
npx wrangler d1 migrations apply kithkey-db --local
npx wrangler dev
```

## Base 배포 예시

```bash
forge script script/DeployBase.s.sol:DeployBase   --rpc-url base_sepolia   --broadcast   --verify
```
