import { useConfig } from "~src/popup/hooks"
import {
  AiJudgmentsSection,
  AiToggleSection,
  ApiKeySection,
  CommunitySection,
  BackupSection,
  BlocklistSection,
  CategorySection,
  PatternsSection,
  RuleHealthSection,
  SamplesSection,
  StatsLine,
  ThresholdSection,
  WhitelistSection
} from "~src/popup/sections"

function IndexPopup() {
  const { config, loaded, setValue } = useConfig()

  if (!loaded) return null

  return (
    <div style={{ padding: 16, minWidth: 320, fontFamily: "sans-serif" }}>
      <h2 style={{ margin: 0, marginBottom: 12 }}>知乎屏蔽</h2>
      <CategorySection config={config} setValue={setValue} />
      <h3 style={{ margin: "0 0 8px", fontSize: 14, color: "#646464" }}>
        AI 软广识别(DeepSeek / 本地模型)
      </h3>
      <AiToggleSection config={config} setValue={setValue} />
      <CommunitySection config={config} setValue={setValue} />
      <PatternsSection />
      <ApiKeySection baseUrl={config.aiBaseUrl} />
      <ThresholdSection config={config} setValue={setValue} />
      <StatsLine aiEnable={config.aiEnable} />
      <RuleHealthSection />
      <AiJudgmentsSection aiModel={config.aiModel} />
      <WhitelistSection />
      <SamplesSection />
      <BlocklistSection />
      <BackupSection />
    </div>
  )
}

export default IndexPopup
