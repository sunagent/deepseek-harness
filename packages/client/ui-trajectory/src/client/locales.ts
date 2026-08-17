/** `trajectory` namespace dictionaries (view, toolbar, table, and timeline strings). */

/** Dictionary namespace owned by this plugin. */
export const NS = 'trajectory'

/** The trajectory dictionary key set (the source of truth for both locales). */
export type TrajectoryKey =
  | 'view.trajectory'
  | 'toolbar.aria'
  | 'toolbar.duration'
  | 'toolbar.useActualDuration'
  | 'toolbar.useEqualWidth'
  | 'toolbar.actualTime'
  | 'toolbar.turns'
  | 'toolbar.expandTurns'
  | 'toolbar.collapseTurns'
  | 'toolbar.calls'
  | 'toolbar.expandCalls'
  | 'toolbar.collapseCalls'
  | 'toolbar.search'
  | 'toolbar.searchPlaceholder'
  | 'table.notAvailable'
  | 'table.started'
  | 'table.totalDuration'
  | 'table.duration'
  | 'table.generation'
  | 'table.throughput'
  | 'table.tokens'
  | 'table.reasoning'
  | 'table.content'
  | 'table.thinking'
  | 'table.usageNotReported'
  | 'table.input'
  | 'table.cached'
  | 'table.cacheCreated'
  | 'table.other'
  | 'table.output'
  | 'table.thisRequest'
  | 'table.sessionCumulative'
  | 'table.optionsNotRecorded'
  | 'table.sourceNotRecorded'
  | 'table.noToolsInRequest'
  | 'table.noSystemPromptInRequest'
  | 'table.schemaUnavailable'
  | 'table.parameters'
  | 'table.toolCalls'
  | 'table.subtoolCalls'
  | 'table.retryDelay'
  | 'table.assistantMessage'
  | 'table.toolCall'
  | 'table.status'
  | 'table.purpose'
  | 'table.provider'
  | 'table.model'
  | 'table.error'
  | 'table.retry'
  | 'table.result'
  | 'table.source'
  | 'table.hierarchy'
  | 'table.unknown'
  | 'table.user'
  | 'table.plugin'
  | 'table.goal'
  | 'table.compaction'
  | 'table.compacted'
  | 'table.failed'
  | 'table.pending'
  | 'table.completed'
  | 'table.scheduled'
  | 'table.scheduledOf'
  | 'table.showLocalTime'
  | 'table.showUnixTimestamp'
  | 'table.notRecorded'
  | 'table.stepStartUnavailable'
  | 'table.firstTokenUnavailable'
  | 'table.usageUnavailable'
  | 'table.outputTokensUnavailable'
  | 'table.durationTooShort'
  | 'table.betweenTurns'
  | 'table.toolCallOnly'
  | 'table.listToolCallOnly'
  | 'table.noContent'
  | 'table.noOutput'
  | 'table.noPayloadCaptured'
  | 'table.noResultCaptured'
  | 'table.loadEarlierHistory'
  | 'table.loadingEarlierHistory'
  | 'table.loadingTrajectory'
  | 'table.requestOptionsJson'
  | 'table.messageSourceJson'
  | 'table.resultJson'
  | 'table.requestTiming'
  | 'table.systemPrompt'
  | 'table.tools'
  | 'table.openToolCallSummary'
  | 'table.openImage'
  | 'table.eventDetails'
  | 'table.resizeEventDetails'
  | 'table.resizeDragTitle'
  | 'table.closeDetails'
  | 'table.timingSource'
  | 'table.sessionTimestamps'
  | 'table.sessionTimestampsRunning'
  | 'table.summary'
  | 'table.rawOutput'
  | 'table.raw'
  | 'table.preview'
  | 'table.payload'
  | 'table.schema'
  | 'table.timing'
  | 'table.options'
  | 'table.usage'
  | 'table.diff'
  | 'table.summaryStepSingular'
  | 'table.summaryStepPlural'
  | 'table.summaryToolCallSingular'
  | 'table.summaryToolCallPlural'
  | 'table.collapsedTurnSummary'
  | 'table.collapsedAssistantSummary'
  | 'timeline.aria'
  | 'timeline.overviewAria'
  | 'timeline.noData'
  | 'timeline.total'
  | 'timeline.started'
  | 'timeline.decoding'
  | 'timeline.clickToLoadEarlier'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The trajectory view tab label and toolbar, table, and timeline strings. */
    'trajectory': TrajectoryKey
  }
}

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh: Record<TrajectoryKey, string> = {
  'view.trajectory': '轨迹',
  'toolbar.aria': '轨迹工具栏',
  'toolbar.duration': '时长',
  'toolbar.useActualDuration': '使用实际时长',
  'toolbar.useEqualWidth': '使用等宽操作',
  'toolbar.actualTime': '实际时间',
  'toolbar.turns': '轮次',
  'toolbar.expandTurns': '展开轮次',
  'toolbar.collapseTurns': '折叠轮次',
  'toolbar.calls': '调用',
  'toolbar.expandCalls': '展开调用',
  'toolbar.collapseCalls': '折叠调用',
  'toolbar.search': '搜索轨迹',
  'toolbar.searchPlaceholder': '搜索',
  'table.notAvailable': '不可用',
  'table.started': '开始',
  'table.totalDuration': '总时长',
  'table.duration': '时长',
  'table.generation': '生成',
  'table.throughput': '吞吐',
  'table.tokens': 'Token',
  'table.reasoning': '推理',
  'table.content': '内容',
  'table.thinking': '思考',
  'table.usageNotReported': '未报告用量',
  'table.input': '输入',
  'table.cached': '缓存',
  'table.cacheCreated': '缓存创建',
  'table.other': '其他',
  'table.output': '输出',
  'table.thisRequest': '本次请求',
  'table.sessionCumulative': '会话累计',
  'table.optionsNotRecorded': '未记录选项',
  'table.sourceNotRecorded': '未记录来源',
  'table.noToolsInRequest': '此请求中没有工具',
  'table.noSystemPromptInRequest': '此请求中没有系统提示词',
  'table.schemaUnavailable': '架构不可用',
  'table.parameters': '参数',
  'table.toolCalls': '工具调用',
  'table.subtoolCalls': '子工具调用',
  'table.retryDelay': '重试延迟',
  'table.assistantMessage': '助手消息',
  'table.toolCall': '工具调用',
  'table.status': '状态',
  'table.purpose': '用途',
  'table.provider': '提供方',
  'table.model': '模型',
  'table.error': '错误',
  'table.retry': '重试',
  'table.result': '结果',
  'table.source': '来源',
  'table.hierarchy': '层级',
  'table.unknown': '未知',
  'table.user': '用户',
  'table.plugin': '插件',
  'table.goal': '目标',
  'table.compaction': '压缩',
  'table.compacted': '已压缩',
  'table.failed': '失败',
  'table.pending': '等待中',
  'table.completed': '已完成',
  'table.scheduled': '计划于',
  'table.scheduledOf': ' / ',
  'table.showLocalTime': '显示本地时间',
  'table.showUnixTimestamp': '显示 Unix 时间戳',
  'table.notRecorded': '未记录',
  'table.stepStartUnavailable': '步骤开始时间不可用',
  'table.firstTokenUnavailable': '首个 Token 不可用',
  'table.usageUnavailable': '用量不可用',
  'table.outputTokensUnavailable': '输出 Token 不可用',
  'table.durationTooShort': '时长过短',
  'table.betweenTurns': '轮次之间',
  'table.toolCallOnly': '仅工具调用',
  'table.listToolCallOnly': '（仅工具调用）',
  'table.noContent': '无内容',
  'table.noOutput': '无输出',
  'table.noPayloadCaptured': '未捕获载荷',
  'table.noResultCaptured': '未捕获结果',
  'table.loadEarlierHistory': '加载更早的历史',
  'table.loadingEarlierHistory': '正在加载更早的历史…',
  'table.loadingTrajectory': '正在加载轨迹…',
  'table.requestOptionsJson': '请求选项 JSON',
  'table.messageSourceJson': '消息来源 JSON',
  'table.resultJson': '结果 JSON',
  'table.requestTiming': '请求计时',
  'table.systemPrompt': '系统提示词',
  'table.tools': '工具',
  'table.openToolCallSummary': '打开工具调用摘要',
  'table.openImage': '打开图片',
  'table.eventDetails': '事件详情',
  'table.resizeEventDetails': '调整事件详情大小',
  'table.resizeDragTitle': '拖动以调整大小，双击重置',
  'table.closeDetails': '关闭详情',
  'table.timingSource': '计时来源',
  'table.sessionTimestamps': '会话时间戳',
  'table.sessionTimestampsRunning': '会话时间戳（运行中）',
  'table.summary': '摘要',
  'table.rawOutput': '原始输出',
  'table.raw': '原始',
  'table.preview': '预览',
  'table.payload': '载荷',
  'table.schema': '架构',
  'table.timing': '计时',
  'table.options': '选项',
  'table.usage': '用量',
  'table.diff': '差异',
  'table.summaryStepSingular': '个步骤',
  'table.summaryStepPlural': '个步骤',
  'table.summaryToolCallSingular': '次工具调用',
  'table.summaryToolCallPlural': '次工具调用',
  'table.collapsedTurnSummary': '已折叠轮次摘要',
  'table.collapsedAssistantSummary': '已折叠助手摘要',
  'timeline.aria': '轨迹时间线',
  'timeline.overviewAria': '时间线概览；水平拖动以聚焦事件',
  'timeline.noData': '无计时数据',
  'timeline.total': '总计',
  'timeline.started': '开始',
  'timeline.decoding': '解码',
  'timeline.clickToLoadEarlier': '点击加载更早的历史',
}

/** English dictionary. */
export const en: Record<TrajectoryKey, string> = {
  'view.trajectory': 'Trajectory',
  'toolbar.aria': 'Trajectory toolbar',
  'toolbar.duration': 'Duration',
  'toolbar.useActualDuration': 'Use actual duration',
  'toolbar.useEqualWidth': 'Use equal-width operations',
  'toolbar.actualTime': 'Actual time',
  'toolbar.turns': 'Turns',
  'toolbar.expandTurns': 'Expand turns',
  'toolbar.collapseTurns': 'Collapse turns',
  'toolbar.calls': 'Calls',
  'toolbar.expandCalls': 'Expand calls',
  'toolbar.collapseCalls': 'Collapse calls',
  'toolbar.search': 'Search trajectory',
  'toolbar.searchPlaceholder': 'Search',
  'table.notAvailable': 'Not available',
  'table.started': 'Started',
  'table.totalDuration': 'Total duration',
  'table.duration': 'Duration',
  'table.generation': 'Generation',
  'table.throughput': 'Throughput',
  'table.tokens': 'Tokens',
  'table.reasoning': 'Reasoning',
  'table.content': 'Content',
  'table.thinking': 'Thinking',
  'table.usageNotReported': 'Usage not reported',
  'table.input': 'Input',
  'table.cached': 'Cached',
  'table.cacheCreated': 'Cache created',
  'table.other': 'Other',
  'table.output': 'Output',
  'table.thisRequest': 'This request',
  'table.sessionCumulative': 'Session cumulative',
  'table.optionsNotRecorded': 'Options not recorded',
  'table.sourceNotRecorded': 'Source not recorded',
  'table.noToolsInRequest': 'No tools in this request',
  'table.noSystemPromptInRequest': 'No system prompt in this request',
  'table.schemaUnavailable': 'Schema unavailable',
  'table.parameters': 'Parameters',
  'table.toolCalls': 'Tool calls',
  'table.subtoolCalls': 'Subtool calls',
  'table.retryDelay': 'Retry delay',
  'table.assistantMessage': 'Assistant Message',
  'table.toolCall': 'Tool Call',
  'table.status': 'Status',
  'table.purpose': 'Purpose',
  'table.provider': 'Provider',
  'table.model': 'Model',
  'table.error': 'Error',
  'table.retry': 'Retry',
  'table.result': 'Result',
  'table.source': 'Source',
  'table.hierarchy': 'Hierarchy',
  'table.unknown': 'Unknown',
  'table.user': 'User',
  'table.plugin': 'Plugin',
  'table.goal': 'Goal',
  'table.compaction': 'Compaction',
  'table.compacted': 'Compacted',
  'table.failed': 'Failed',
  'table.pending': 'Pending',
  'table.completed': 'Completed',
  'table.scheduled': 'Scheduled ',
  'table.scheduledOf': ' of ',
  'table.showLocalTime': 'Show local time',
  'table.showUnixTimestamp': 'Show Unix timestamp',
  'table.notRecorded': 'Not recorded',
  'table.stepStartUnavailable': 'Step start unavailable',
  'table.firstTokenUnavailable': 'First token unavailable',
  'table.usageUnavailable': 'Usage unavailable',
  'table.outputTokensUnavailable': 'Output tokens unavailable',
  'table.durationTooShort': 'Duration too short',
  'table.betweenTurns': 'Between turns',
  'table.toolCallOnly': 'Tool call only',
  'table.listToolCallOnly': '(tool call only)',
  'table.noContent': 'No content',
  'table.noOutput': 'No output',
  'table.noPayloadCaptured': 'No payload captured',
  'table.noResultCaptured': 'No result captured',
  'table.loadEarlierHistory': 'Load earlier history',
  'table.loadingEarlierHistory': 'Loading earlier history…',
  'table.loadingTrajectory': 'Loading trajectory…',
  'table.requestOptionsJson': 'Request options JSON',
  'table.messageSourceJson': 'Message source JSON',
  'table.resultJson': 'Result JSON',
  'table.requestTiming': 'Request Timing',
  'table.systemPrompt': 'System Prompt',
  'table.tools': 'Tools',
  'table.openToolCallSummary': 'Open tool call summary',
  'table.openImage': 'Open image',
  'table.eventDetails': 'Event details',
  'table.resizeEventDetails': 'Resize event details',
  'table.resizeDragTitle': 'Drag to resize. Double-click to reset.',
  'table.closeDetails': 'Close details',
  'table.timingSource': 'Timing source',
  'table.sessionTimestamps': 'Session timestamps',
  'table.sessionTimestampsRunning': 'Session timestamps (running)',
  'table.summary': 'Summary',
  'table.rawOutput': 'Raw Output',
  'table.raw': 'Raw',
  'table.preview': 'Preview',
  'table.payload': 'Payload',
  'table.schema': 'Schema',
  'table.timing': 'Timing',
  'table.options': 'Options',
  'table.usage': 'Usage',
  'table.diff': 'Diff',
  'table.summaryStepSingular': 'step',
  'table.summaryStepPlural': 'steps',
  'table.summaryToolCallSingular': 'tool call',
  'table.summaryToolCallPlural': 'tool calls',
  'table.collapsedTurnSummary': 'Collapsed turn summary',
  'table.collapsedAssistantSummary': 'Collapsed assistant summary',
  'timeline.aria': 'Trajectory timeline',
  'timeline.overviewAria': 'Timeline overview; drag horizontally to focus events',
  'timeline.noData': 'No timing data',
  'timeline.total': 'Total',
  'timeline.started': 'Started',
  'timeline.decoding': 'Decoding',
  'timeline.clickToLoadEarlier': 'Click to load earlier history',
}
