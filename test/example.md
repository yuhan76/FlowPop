```mermaid
flowchart LR
    A[代码 / Prompt / 真实 Trace] --> B[Discover<br/>发现问题与风险]
    B --> C[EvalsWiki<br/>沉淀行为知识]
    C --> D[Eval<br/>构建评测用例]
    D --> E[验证评分器并冻结]
    E --> F[运行基线评测]
    F --> G[Improve<br/>分析失败并修改 Agent]
    G --> H{效果提升且无回归？}
    H -->|是| I[保留修改]
    H -->|否| J[放弃修改]
    I --> B
    J --> G
```
