package repository

import (
	"context"
	"time"

	"github.com/aide-family/moon/app/alioth/pkg/bo"
)

// DatasourceRepo 读写数据源，并向对应驱动发起查询。接口不暴露 ent。
type DatasourceRepo interface {
	CreateDatasource(ctx context.Context, in bo.Datasource) (*bo.Datasource, error)
	UpdateDatasource(ctx context.Context, in bo.Datasource) (*bo.Datasource, error)
	UpdateDatasourceStatus(ctx context.Context, namespaceUID, uid, status string) (*bo.Datasource, error)
	DeleteDatasource(ctx context.Context, namespaceUID, uid string) error
	GetDatasource(ctx context.Context, namespaceUID, uid string) (*bo.Datasource, error)
	ListDatasources(ctx context.Context, namespaceUID string, page, pageSize int, name, kind string, drivers []string) ([]bo.Datasource, int, error)
	ListDatasourcesByMatchers(ctx context.Context, namespaceUID, driver, matchersJSON string) ([]bo.Datasource, error)
	// ListDatasourceUIDsByLevel 返回使用某个数据源等级的数据源，等级改名或删除后用于收口事件。
	ListDatasourceUIDsByLevel(ctx context.Context, namespaceUID, levelUID string) ([]string, error)
	SelectDatasources(ctx context.Context, namespaceUID string, limit int, lastUID, kind string, drivers []string) ([]bo.SelectItem, error)
	DatasourceStatus(ctx context.Context, item bo.Datasource) (string, error)
	DatasourceMetadata(ctx context.Context, item bo.Datasource) (*bo.DatasourceMetadata, error)
	ListMetrics(ctx context.Context, item bo.Datasource) ([]bo.DatasourceMetric, error)
	MetricDetail(ctx context.Context, item bo.Datasource, name string) (string, error)
	InstantQuery(ctx context.Context, item bo.Datasource, expr string, at int64) (string, error)
	// InstantValue 执行一次即时查询并取出第一个采样值。查询成功但没有采样时
	// found 为 false 且 err 为 nil，调用方据此区分「空结果」和「查询失败」。
	InstantValue(ctx context.Context, item bo.Datasource, expr string) (value float64, found bool, err error)
	RangeQuery(ctx context.Context, item bo.Datasource, expr string, start, end, step int64) (string, error)
	QueryLogs(ctx context.Context, item bo.Datasource, query string, start, end int64, limit int, direction string) (string, error)
	ProxyQuery(ctx context.Context, item bo.Datasource, method, path, body string) (string, error)
	// —— PostgreSQL 数据源的库表浏览、只读查询与结构变更 ——
	// SqlDatabases 列出可连接的库。database 为空时使用连接串里的库。
	SqlDatabases(ctx context.Context, item bo.Datasource) ([]string, error)
	SqlSchemas(ctx context.Context, item bo.Datasource, database string) ([]string, error)
	SqlTables(ctx context.Context, item bo.Datasource, database, schema string) ([]bo.SqlTable, error)
	SqlTableColumns(ctx context.Context, item bo.Datasource, database, schema, table string) ([]bo.SqlColumn, error)
	SqlTableIndexes(ctx context.Context, item bo.Datasource, database, schema, table string) ([]bo.SqlIndex, error)
	// QuerySql 在只读事务里执行一条查询，最多返回 maxRows 行。
	QuerySql(ctx context.Context, item bo.Datasource, database, statement string, maxRows int) (*bo.SqlQueryResult, error)
	// SqlTableData 分页读取一张表的数据。按主键排序，没有主键时按物理行号排序。
	SqlTableData(ctx context.Context, item bo.Datasource, database, schema, table string, page, pageSize int) (*bo.SqlTableRows, error)
	// CreateSqlTable、AlterSqlTable 和 DropSqlTable 在事务里执行结构变更，
	// 成功和失败都写一条审计，operatorUID 是操作人。
	CreateSqlTable(ctx context.Context, item bo.Datasource, in bo.CreateSqlTableInput, operatorUID string) (string, error)
	AlterSqlTable(ctx context.Context, item bo.Datasource, in bo.AlterSqlTableInput, operatorUID string) ([]string, error)
	DropSqlTable(ctx context.Context, item bo.Datasource, in bo.DropSqlTableInput, operatorUID string) (string, error)
	// ListSqlAudits 按时间倒序返回某个数据源的 DDL 审计。
	ListSqlAudits(ctx context.Context, namespaceUID, datasourceUID string, page, pageSize int) ([]bo.SqlAudit, int, error)
}

// AlertDictionaryRepo 读写告警字典。条目类型是告警级别或数据源级别。
type AlertDictionaryRepo interface {
	CreateAlertDictionary(ctx context.Context, in bo.AlertDictionary) (*bo.AlertDictionary, error)
	UpdateAlertDictionary(ctx context.Context, in bo.AlertDictionary) (*bo.AlertDictionary, error)
	UpdateAlertDictionaryStatus(ctx context.Context, namespaceUID, uid, status string) (*bo.AlertDictionary, error)
	DeleteAlertDictionary(ctx context.Context, namespaceUID, uid string) error
	GetAlertDictionary(ctx context.Context, namespaceUID, uid string) (*bo.AlertDictionary, error)
	ListAlertDictionaries(ctx context.Context, namespaceUID string, page, pageSize int, kind, name string) ([]bo.AlertDictionary, int, error)
}

// AlertRuleRepo 读写规则组、规则和级别条件，并给出到期候选。
type AlertRuleRepo interface {
	CreateAlertRuleGroup(ctx context.Context, in bo.AlertRuleGroup) (*bo.AlertRuleGroup, error)
	UpdateAlertRuleGroup(ctx context.Context, in bo.AlertRuleGroup) (*bo.AlertRuleGroup, error)
	UpdateAlertRuleGroupStatus(ctx context.Context, namespaceUID, uid, status string) (*bo.AlertRuleGroup, error)
	DeleteAlertRuleGroup(ctx context.Context, namespaceUID, uid string) error
	GetAlertRuleGroup(ctx context.Context, namespaceUID, uid string) (*bo.AlertRuleGroup, error)
	ListAlertRuleGroups(ctx context.Context, namespaceUID string, page, pageSize int, name string) ([]bo.AlertRuleGroup, int, error)
	ListAllAlertRuleGroups(ctx context.Context, namespaceUID string) ([]bo.AlertRuleGroup, error)
	LabelOptions(ctx context.Context, namespaceUID string) ([]bo.LabelOption, error)
	CreateAlertRule(ctx context.Context, in bo.AlertRule) (*bo.AlertRule, error)
	UpdateAlertRule(ctx context.Context, in bo.AlertRule) (*bo.AlertRule, error)
	// MoveAlertRule 只修改规则归属的规则组，不改表达式、级别条件或调度时间。
	MoveAlertRule(ctx context.Context, namespaceUID, uid, groupUID string) (*bo.AlertRule, error)
	UpdateAlertRuleStatus(ctx context.Context, namespaceUID, uid, status string) (*bo.AlertRule, error)
	DeleteAlertRule(ctx context.Context, namespaceUID, uid string) error
	GetAlertRule(ctx context.Context, namespaceUID, uid string) (*bo.AlertRule, error)
	ListAlertRules(ctx context.Context, namespaceUID string, page, pageSize int, groupUIDs []string, name string, drivers []string) ([]bo.AlertRule, int, error)
	ListRuleUIDs(ctx context.Context, namespaceUID, groupUID string) ([]string, error)
	ListEvalCandidates(ctx context.Context, now time.Time) ([]bo.AlertRule, error)
	ScheduleDue(ctx context.Context, now, next time.Time) error
	ListScheduled(ctx context.Context) ([]bo.AlertRule, error)
	// ListProbeRulesDue 返回到期的探测规则，调度按每条规则自己的周期推进。
	ListProbeRulesDue(ctx context.Context, now time.Time) ([]bo.AlertRule, error)
	// SetProbeSchedule 写入探测规则本轮槽位与下一次探测时间。
	SetProbeSchedule(ctx context.Context, uid string, slot, next time.Time) error
	// ListProbeRulesForClaim 返回当前窗口内可领取的探测规则。
	ListProbeRulesForClaim(ctx context.Context, now time.Time) ([]bo.AlertRule, error)
	GetAlertRuleByUID(ctx context.Context, uid string) (*bo.AlertRule, error)
	ClearScheduledSlot(ctx context.Context, ruleUID string, slot time.Time) error
}

// AlertEventRepo 读写告警事件、当前 FIRING 占位和评测批次。
type AlertEventRepo interface {
	ApplyReport(ctx context.Context, rule bo.AlertRule, report bo.EvalReport) error
	HasBatch(ctx context.Context, ruleUID, datasourceUID string, slot time.Time) (bool, error)
	ListFiringFingerprints(ctx context.Context, namespaceUID, ruleUID, datasourceUID string) ([]string, error)
	AllBatchesRecorded(ctx context.Context, ruleUID string, datasourceUIDs []string, slot time.Time) (bool, error)
	ListEvents(ctx context.Context, namespaceUID string, filter bo.AlertEventListFilter, page, pageSize int) ([]bo.AlertEvent, int, error)
	// CountEvents 只统计符合条件的告警数量，不读取列表数据。
	CountEvents(ctx context.Context, namespaceUID string, filter bo.AlertEventListFilter) (int, error)
	ListEventUIDsForUser(ctx context.Context, namespaceUID, memberUID string, tokens []string) ([]string, error)
	GetEvent(ctx context.Context, namespaceUID, uid string) (*bo.AlertEvent, error)
	Intervene(ctx context.Context, namespaceUID string, uids []string, userUID string) error
	// AckEvent 认领一条 FIRING 事件；同一用户重复认领是幂等操作。
	AckEvent(ctx context.Context, namespaceUID, uid, userUID string) (*bo.AlertEvent, error)
	// UnackEvent 取消认领一条 FIRING 事件。
	UnackEvent(ctx context.Context, namespaceUID, uid, userUID string) (*bo.AlertEvent, error)
	// ListEventActions 按时间正序返回一条事件的处置时间线。
	ListEventActions(ctx context.Context, namespaceUID, eventUID string) ([]bo.AlertEventAction, error)
	// Suppress 抑制一条实时告警。until 为空表示永久抑制，不设到期时间。
	Suppress(ctx context.Context, namespaceUID, uid string, until *time.Time) error
	RecoverManual(ctx context.Context, namespaceUID string, uids []string) error
	// RecoverSource 把仍在触发的事件记为恢复。规则、数据源、级别都为空时不处理。
	RecoverSource(ctx context.Context, namespaceUID string, ruleUIDs, datasourceUIDs, levelUIDs []string) error
	// ResolveLevelNames 返回告警级别 UID 到名称的映射，供探测事件渲染模板时
	// 把 alert_level 放进 $labels。
	ResolveLevelNames(ctx context.Context, levelUIDs []string) (map[string]string, error)
	// ApplyProbeHits 写一次探测命中，事件字段与查询事件一致；scope 只作用于该目标。
	ApplyProbeHits(ctx context.Context, rule bo.AlertRule, group bo.ProbeTargetGroup, target bo.ProbeTarget, slot time.Time, hits []bo.EvalHit) ([]bo.AlertEvent, error)
	// RecoverProbeTargets 把仍在触发、且标签里 probe_target_uid 命中的探测事件记为恢复。
	// 目标被删除、停用或改到别的目标组时使用。
	RecoverProbeTargets(ctx context.Context, namespaceUID string, targetUIDs []string) error
	// RecoverAvailability 只恢复某个数据源当前触发的可用性事件，不影响该数据源下的规则事件。
	RecoverAvailability(ctx context.Context, namespaceUID, datasourceUID string) error
	Stats(ctx context.Context, namespaceUID string) (bo.AlertStats, error)
	// Insight 按本地自然日聚合区间内的告警：新增、恢复、级别分布与闭环时长分位数。
	Insight(ctx context.Context, namespaceUID string, from, to time.Time, loc *time.Location) (bo.AlertInsight, error)
	// AnalysisSummary 统计分析窗口内的事件总数、去重指纹数和重复事件数。
	AnalysisSummary(ctx context.Context, namespaceUID string, scope bo.AlertAnalysisScope) (bo.AlertAnalysisSummary, error)
	// AnalysisTrend 按本地时区的小时、天、周或月分桶统计事件数。
	AnalysisTrend(ctx context.Context, namespaceUID string, scope bo.AlertAnalysisScope, granularity string) (bo.AlertAnalysisTrend, error)
	// AnalysisStatus 统计分析窗口内按事件状态分布的事件数。
	AnalysisStatus(ctx context.Context, namespaceUID string, scope bo.AlertAnalysisScope) (bo.AlertAnalysisStatus, error)
	// AnalysisLevel 统计分析窗口内按告警级别分布的事件数。
	AnalysisLevel(ctx context.Context, namespaceUID string, scope bo.AlertAnalysisScope) (bo.AlertAnalysisLevel, error)
	// AnalysisFingerprints 统计出现 2 次及以上的指纹，按事件数降序取前 limit 个。
	AnalysisFingerprints(ctx context.Context, namespaceUID string, scope bo.AlertAnalysisScope, limit int) (bo.AlertAnalysisFingerprints, error)
	// AnalysisRecovery 统计自动恢复与人工恢复的闭环时长中位数和 P90。
	AnalysisRecovery(ctx context.Context, namespaceUID string, scope bo.AlertAnalysisScope) (bo.AlertAnalysisRecovery, error)
	// BackfillHistory 把主库里遗留的已恢复事件迁移到历史分片，兼容升级前的数据。
	BackfillHistory(ctx context.Context, limit int) (int, error)
}
