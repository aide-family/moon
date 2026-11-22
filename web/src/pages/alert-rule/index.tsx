import {
  ChevronDown,
  ChevronRight,
  EllipsisVertical,
  Search,
  Trash2,
} from "lucide-react"
import { useEffect, useMemo, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"
import { useSearchParams } from "react-router-dom"
import { toast } from "sonner"

import { listAlertDictionaries } from "@/api/alert-dictionary"
import type { AlertDictionaryItem } from "@/api/alert-dictionary/types"
import { listLabelOptions } from "@/api/label"
import type { LabelOption } from "@/api/label"
import {
  createAlertRule,
  createAlertRuleGroup,
  deleteAlertRule,
  deleteAlertRuleGroup,
  getAlertRule,
  listAllAlertRuleGroups,
  listAlertRules,
  moveAlertRule,
  updateAlertRule,
  updateAlertRuleGroup,
  updateAlertRuleGroupStatus,
  updateAlertRuleStatus,
} from "@/api/alert-rule"
import type {
  AlertRuleGroupItem,
  AlertRuleItem,
  AlertRuleLevelInput,
  AlertRuleVariable,
  SaveAlertRuleParams,
} from "@/api/alert-rule/types"
import { listDatasources } from "@/api/datasource"
import type { DatasourceItem } from "@/api/datasource/types"
import { ApiError } from "@/api/http"
import { listProbeTargetGroups } from "@/api/probe-target"
import type { ProbeTargetGroupItem } from "@/api/probe-target/types"
import { useSession } from "@/auth/session"
import {
  authorizedDatasourceDrivers,
  authorizedProbeDrivers,
} from "@/lib/feature-catalog"
import { ConfirmAction } from "@/components/confirm-action"
import { DetailSheet } from "@/components/detail-sheet"
import type { FilterChip } from "@/components/filter-chips"
import { FormField, KeyValueRowLabels } from "@/components/form-field"
import {
  LabelEditor,
  labelErrorKey,
  labelsFromJSON,
  labelsToJSON,
  type LabelRow,
} from "@/components/label-editor"
import { ListFilter } from "@/components/list-filter"
import { PageHeader } from "@/components/page-header"
import {
  LogQLEditor,
  LogsQLEditor,
  PromQLEditor,
} from "@/components/query-expression-editor"
import { RowActions, type RowAction } from "@/components/row-actions"
import { SearchableSelect } from "@/components/searchable-select"
import { ListFrame } from "@/components/list-frame"
import { MultiSelect } from "@/components/multi-select"
import { StatusBadge } from "@/components/status-badge"
import { StepForm } from "@/components/step-form"
import { TemplateEditor } from "@/components/template-editor"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { Field, FieldLabel } from "@/components/ui/field"
import { LabelTags } from "@/components/label-tags"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { TableActionsHead, TableStatusHead } from "@/components/table-heads"
import { enumLabel } from "@/lib/enum-label"
import {
  checkField,
  collectFieldErrors,
  formatError,
  hasFieldErrors,
  maxLength,
  patternHint,
  requiredError,
  requiredField,
  type FieldErrors,
} from "@/lib/form"
import { failureMessage, readFormError } from "@/lib/form-error"
import { parseLabelPairs, serializeLabelPairs, type LabelPair } from "@/lib/labels"
import { loadAllPagedItems } from "@/lib/select-pages"
import { useFilterDraft } from "@/hooks/use-filter-draft"

import { AlertRuleDetailSheet } from "./detail"
import {
  alertRuleGroupDescendantUids,
  alertRuleGroupSubtreeHeight,
  buildAlertRuleGroupTree,
  flattenAlertRuleGroupTree,
  visibleAlertRuleGroupUids,
  type AlertRuleGroupNode,
} from "./group-tree"
import {
  datasourceMatchKeys,
  datasourceMatchValues,
  isProbeDriver,
  matchDatasourceCount,
  matchedDatasourceUid,
  matchedProbeTargetGroups,
  probeGroupNamesMatcher,
  probeMetricsForDriver,
  probeTargetMatchKeys,
  probeTargetMatchPreview,
  probeTargetMatchValues,
  ruleLabelKeys,
} from "./matching"
import { AlertRuleExpr } from "./rule-expr"

// 规则不再保存类型，只保存驱动；数据源匹配也只按驱动。
const drivers = [
  "METRICS_PROMETHEUS",
  "METRICS_VICTORIA_METRICS",
  "LOGS_ELASTICSEARCH",
  "LOGS_LOKI",
  "LOGS_VLOGS",
  "TRACE_JAEGER",
  "PROBE_HTTP",
  "PROBE_TCP",
  "PROBE_ICMP",
  "PROBE_DNS",
  "PROBE_TLS",
]
// 探测规则：匹配同类型目标组而不是数据源，观测指标与探测周期随规则保存。
const probeIntervals = [15, 30, 60, 300]
// 规则列表的每页条数；规则组改为一次加载全量、本地树形展示，不再共用分页。
const rulePageSize = 20
const conditions = ["EQ", "NE", "GT", "GTE", "LT", "LTE", "IN", "NOT_IN"]
const samples = ["FOR", "MAX", "MIN"]

// 自定义变量的前端约束与后端 alertrule.prepare 保持一致：
// 名字是 ASCII 模板标识符且在规则内唯一，数量/长度有上限，保留名不能再定义。
const maxRuleVariables = 20
const ruleVariableNameMax = 32
const ruleVariableExprMax = 4096
const ruleVariableDescriptionMax = 200
const ruleVariableNamePattern = /^[A-Za-z_][A-Za-z0-9_]{0,31}$/
const reservedRuleVariableNames = new Set([
  "labels",
  "value",
  "externalURL",
  "externalLabels",
])

// 后端 validateRuleVariables 的固定错误原文 → 变量区的 i18n key。原文变化时
// 退回通用提示，不会把英文原文直接显示在中文界面里。
const ruleVariableErrorKeys: Record<string, string> = {
  "too many variables": "alertRule.variableCountExceeded",
  "invalid variable name": "alertRule.variableNameInvalid",
  "reserved variable name": "alertRule.variableNameReserved",
  "duplicate variable name": "alertRule.variableNameDuplicate",
  "empty variable expr": "alertRule.variableExprRequired",
  "variable expr is too long": "alertRule.variableExprTooLong",
  "variable description is too long": "alertRule.variableDescriptionTooLong",
  "invalid variable template": "alertRule.variableExprInvalid",
}

const emptyVariable: AlertRuleVariable = { name: "", expr: "", description: "" }

// 变量查询语句的语言跟随规则驱动：不同数据源的示例不能混用，链路规则尚未
// 参与评测，因此不展示任何查询示例。返回 i18n key 的后缀。
function variableDriverKey(driver: string): "Metrics" | "Loki" | "Vlogs" | "Es" | "Trace" {
  switch (driver) {
    case "LOGS_LOKI":
      return "Loki"
    case "LOGS_VLOGS":
      return "Vlogs"
    case "LOGS_ELASTICSEARCH":
      return "Es"
    case "TRACE_JAEGER":
      return "Trace"
    default:
      return "Metrics"
  }
}

interface RuleDraft {
  name: string
  driver: string
  expr: string
  labels: LabelRow[]
  datasourceLabels: LabelPair[]
  probeGroupLabels: LabelPair[]
  probeIntervalSeconds: number
  probeMetric: string
  summary: string
  description: string
  variables: AlertRuleVariable[]
  levels: AlertRuleLevelInput[]
}

const emptyLevel: AlertRuleLevelInput = {
  condition: "GT",
  sample: "FOR",
  threshold: "",
  forSeconds: 0,
  levelUid: "",
}

const emptyRule: RuleDraft = {
  name: "",
  driver: "METRICS_PROMETHEUS",
  expr: "",
  labels: [],
  datasourceLabels: [{ key: "", value: "" }],
  probeGroupLabels: [],
  probeIntervalSeconds: 30,
  probeMetric: "UP",
  summary: "",
  description: "",
  variables: [],
  levels: [{ ...emptyLevel }],
}

/** 列表「观测对象」列：探测规则展示匹配到的目标组与目标数。 */
function ProbeTargetMatchCell({
  groups,
  driver,
  matchers,
}: {
  groups: ProbeTargetGroupItem[]
  driver: string
  matchers: string
}) {
  const { t } = useTranslation()
  const pairs = parseLabelPairs(matchers)
  const matched = matchedProbeTargetGroups(groups, driver, pairs)
  const preview = probeTargetMatchPreview(groups, driver, pairs)
  if (matched.length === 0) {
    return (
      <span className="text-xs text-warning">
        {t("alertRule.probeNoMatchedGroup")}
      </span>
    )
  }
  const shown = matched.slice(0, 5)
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap gap-1">
        {shown.map((group) => (
          <StatusBadge
            key={group.uid}
            value="PROBE"
            label={group.name}
            tone="primary"
          />
        ))}
        {matched.length > shown.length ? (
          <span className="text-xs text-muted-foreground">
            +{matched.length - shown.length}
          </span>
        ) : null}
      </div>
      <p className="text-xs text-muted-foreground">
        {t("alertRule.probeTargetCount", { count: preview.targets })}
      </p>
    </div>
  )
}

export function AlertRulePage() {
  const { t } = useTranslation()
  const session = useSession()
  const [params, setParams] = useSearchParams()
  const groupUid = params.get("groupUid") || ""
  const ruleUid = params.get("ruleUid") || ""
  const rulePage = Number(params.get("rulePage") || "1")
  const ruleName = params.get("ruleName") || ""
  // 类型分段筛选：空 / query / probe。探测规则与查询规则共用告警规则列表。
  const ruleType = params.get("ruleType") || ""
  const [groupSearch, setGroupSearch] = useState("")
  // 默认全部展开；记录用户主动收起的组，新建/加载后仍保持展开。
  const [collapsedGroupUids, setCollapsedGroupUids] = useState<Set<string>>(
    () => new Set()
  )
  const [ruleFiltersOpen, setRuleFiltersOpen] = useState(false)
  const {
    draft: ruleDraft,
    update: updateRuleDraft,
    dirty: ruleDirty,
    reset: resetRuleDraft,
  } = useFilterDraft({ name: ruleName, ruleType })
  const [groups, setGroups] = useState<AlertRuleGroupItem[]>([])
  const [labelOptions, setLabelOptions] = useState<LabelOption[]>([])
  const [rules, setRules] = useState<AlertRuleItem[]>([])
  const [ruleTotal, setRuleTotal] = useState(0)
  const [levels, setLevels] = useState<AlertDictionaryItem[]>([])
  const [sources, setSources] = useState<DatasourceItem[]>([])
  const [probeGroups, setProbeGroups] = useState<ProbeTargetGroupItem[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [loadError, setLoadError] = useState("")
  const [groupDetail, setGroupDetail] = useState<AlertRuleGroupItem | null>(
    null
  )
  const [attempt, setAttempt] = useState(0)
  const [groupOpen, setGroupOpen] = useState(false)
  const [groupName, setGroupName] = useState("")
  const [groupParentUid, setGroupParentUid] = useState("")
  const [groupLabels, setGroupLabels] = useState<LabelRow[]>([])
  const [editingGroup, setEditingGroup] = useState<AlertRuleGroupItem | null>(
    null
  )
  const [ruleOpen, setRuleOpen] = useState(false)
  const [editingRule, setEditingRule] = useState<AlertRuleItem | null>(null)
  // 移动规则只改 groupUid，单独持有弹窗状态，避免覆盖新建/编辑表单的草稿。
  const [movingRule, setMovingRule] = useState<AlertRuleItem | null>(null)
  const [moveGroupUid, setMoveGroupUid] = useState("")
  const [moveError, setMoveError] = useState("")
  const [moveFieldErrors, setMoveFieldErrors] = useState<FieldErrors>({})
  const [movePending, setMovePending] = useState(false)
  const [form, setForm] = useState<RuleDraft>(emptyRule)
  // 规则跟随数据源 / 探测类型：只提供套餐已开通的驱动，未授权类型不出现在规则里。
  // SQL 数据源暂不参与规则评测，即使套餐已开通也不出现在规则驱动里。
  const allowedDrivers = useMemo(
    () => [
      ...authorizedDatasourceDrivers(session.features).filter(
        (driver) => driver !== "SQL_POSTGRESQL"
      ),
      ...authorizedProbeDrivers(session.features),
    ],
    [session.features]
  )
  const canCreateProbeRule = allowedDrivers.some(isProbeDriver)

  function defaultRule(): RuleDraft {
    return { ...emptyRule, driver: allowedDrivers[0] ?? "METRICS_PROMETHEUS" }
  }
  const [formStep, setFormStep] = useState(0)
  const [error, setError] = useState("")
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const [pending, setPending] = useState(false)
  const [detail, setDetail] = useState<AlertRuleItem | null>(null)
  const [failedRuleUid, setFailedRuleUid] = useState("")
  const [confirm, setConfirm] = useState<{
    kind: "group" | "rule"
    action: "disable" | "delete"
    uid: string
  } | null>(null)
  const [confirmError, setConfirmError] = useState("")
  const [shownAction, setShownAction] = useState<"disable" | "delete">(
    "disable"
  )
  const canWrite = session.can("alert_rule:write")
  // 探测规则与查询规则共用表单，按驱动切换匹配区域与判定指标。
  const isProbe = isProbeDriver(form.driver)
  // 观测指标跟随探测类型：HTTP 还能比较状态码与证书天数。
  const formProbeMetrics = useMemo(
    () => probeMetricsForDriver(form.driver),
    [form.driver]
  )
  // 周期换算提示用第一条级别条件的持续秒数（没有条件时为 0，不显示）。
  const levelForSeconds = form.levels[0]?.forSeconds ?? 0
  // 深链规则打不开时（已删除、无权限）仍然按默认规则组展示列表。
  const deepLinkFailed = ruleUid !== "" && failedRuleUid === ruleUid
  // 表达式编辑器和模板补全共用同一个数据源选择；规则标签会并入评测标签。
  const matchedUid = matchedDatasourceUid(
    sources,
    form.driver,
    form.datasourceLabels
  )
  // 探测事件的标签里有 datasource（目标组名）、probe_target、probe_kind，模板补全要带上。
  const labelKeys = useMemo(() => {
    const keys = ruleLabelKeys(labelsToJSON(form.labels).json)
    return isProbe
      ? [...keys, "datasource", "probe_target", "probe_kind"]
      : keys
  }, [form.labels, isProbe])
  // 摘要/描述模板补全用：已声明且格式合法的变量名（空行和非法名字不参与补全）。
  const variableNames = useMemo(
    () =>
      form.variables
        .map((variable) => variable.name.trim())
        .filter((name) => ruleVariableNamePattern.test(name)),
    [form.variables]
  )
  // 表达式编辑器为空时按驱动给出对应语言的示例，避免占位文案和查询语言不匹配。
  const exprPlaceholder =
    form.driver === "LOGS_LOKI"
      ? t("alertRule.exprPlaceholderLoki")
      : form.driver === "LOGS_VLOGS"
        ? t("alertRule.exprPlaceholderVlogs")
        : form.driver === "LOGS_ELASTICSEARCH"
          ? t("alertRule.exprPlaceholderEs")
          : t("alertRule.exprPlaceholderMetrics")
  // 自定义变量的示例、占位和说明按驱动选择，避免在 Loki/ES 规则里出现 PromQL。
  const variableDriver = variableDriverKey(form.driver)
  const variableExprPlaceholder = t(
    `alertRule.variableExprPlaceholder${variableDriver}`
  )
  const variableExprHint = t(`alertRule.variableExprHint${variableDriver}`)
  const variableExample =
    variableDriver === "Trace"
      ? ""
      : t(`alertRule.variableExample${variableDriver}`)
  // 「数据源类型」就是规则驱动：匹配键 = 系统键 + 同驱动启用数据源的自定义标签键。
  // 具体的值在渲染每个匹配标签时按当前键推导。
  const mergeCatalogKeys = useMemo(
    () =>
      (keys: string[]): string[] => {
        const merged = [...keys]
        const seen = new Set(keys)
        for (const option of labelOptions) {
          if (!seen.has(option.key)) {
            seen.add(option.key)
            merged.push(option.key)
          }
        }
        return merged
      },
    [labelOptions]
  )
  function catalogValues(key: string): string[] {
    return labelOptions.find((option) => option.key === key)?.values ?? []
  }
  const datasourceMatchKeyOptions = useMemo(
    () =>
      mergeCatalogKeys(datasourceMatchKeys(sources, form.driver)).map((key) => ({
        value: key,
        label: key,
      })),
    [sources, form.driver, mergeCatalogKeys]
  )
  // 探测规则：匹配键 = probe_group + 同探测类型启用目标组的自定义标签键。
  const probeMatchKeyOptions = useMemo(
    () =>
      mergeCatalogKeys(probeTargetMatchKeys(probeGroups, form.driver)).map(
        (key) => ({ value: key, label: key })
      ),
    [probeGroups, form.driver, mergeCatalogKeys]
  )
  // 「按目标组选择」只列出与规则同探测类型的启用目标组。
  const probeGroupOptions = useMemo(
    () =>
      probeGroups
        .filter(
          (item) => item.driver === form.driver && item.status === "ACTIVE"
        )
        .map((item) => ({ value: item.name, label: item.name })),
    [probeGroups, form.driver]
  )

  // 「按目标组选择」的选中项只从显式 probe_group 匹配器反推。匹配器为空表示
  // 「全部启用目标组」，此时不应把所有组显示成已选，否则看起来像强制选择。
  const selectedProbeGroupNames = useMemo(() => {
    const pair = form.probeGroupLabels.find(
      (item) => item.key.trim() === "probe_group"
    )
    if (!pair || pair.value.trim() === "") {
      return []
    }
    try {
      const pattern = new RegExp(`^(?:${pair.value})$`)
      return probeGroupOptions
        .filter((option) => pattern.test(option.value))
        .map((option) => option.value)
    } catch {
      return []
    }
  }, [probeGroupOptions, form.probeGroupLabels])
  const probeMatchPreview = useMemo(
    () =>
      probeTargetMatchPreview(
        probeGroups,
        form.driver,
        form.probeGroupLabels
      ),
    [probeGroups, form.driver, form.probeGroupLabels]
  )
  function askConfirm(
    kind: "group" | "rule",
    action: "disable" | "delete",
    uid: string
  ) {
    setShownAction(action)
    setConfirm({ kind, action, uid })
  }

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setFailed(false)
      try {
        const result = await listAllAlertRuleGroups()
        if (!active) {
          return
        }
        setGroups(result)
      } catch (err) {
        if (active) {
          setFailed(true)
          setLoadError(failureMessage(err, ""))
          setGroups([])
        }
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [attempt, session.namespaceUid])

  // 全租户标签集合：用于规则里的数据源/目标组标签匹配，补上当前已加载对象
  // 之外的键值；集合外键值仍可在选择器里直接输入。
  useEffect(() => {
    let active = true
    listLabelOptions()
      .then((result) => {
        if (active) {
          setLabelOptions(result.items ?? [])
        }
      })
      .catch(() => {
        if (active) {
          setLabelOptions([])
        }
      })
    return () => {
      active = false
    }
  }, [session.namespaceUid])

  useEffect(() => {
    let active = true
    async function load() {
      if (!groupUid) {
        setRules([])
        setRuleTotal(0)
        return
      }
      try {
        if (!ruleType) {
          const result = await listAlertRules({
            page: rulePage,
            pageSize: rulePageSize,
            groupUid,
            name: ruleName,
            includeDescendants: true,
          })
          if (active) {
            setRules(result.items ?? [])
            setRuleTotal(result.total ?? 0)
          }
          return
        }
        // 列表接口没有 driver 过滤：类型筛选时取回该组全部规则再本地分页，
        // 保证「全部 / 查询规则 / 探测规则」的数量与分页一致。
        const all = await loadAllPagedItems((page, pageSize) =>
          listAlertRules({
            page,
            pageSize,
            groupUid,
            name: ruleName,
            includeDescendants: true,
          })
        )
        const filtered = all.filter((item) =>
          ruleType === "probe"
            ? isProbeDriver(item.driver)
            : !isProbeDriver(item.driver)
        )
        if (!active) {
          return
        }
        const start = (rulePage - 1) * rulePageSize
        setRules(filtered.slice(start, start + rulePageSize))
        setRuleTotal(filtered.length)
      } catch {
        if (active) {
          setRules([])
          setRuleTotal(0)
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [
    groupUid,
    rulePage,
    ruleName,
    ruleType,
    attempt,
    session.namespaceUid,
  ])

  // 实时告警详情的规则名称链接带上 ruleUid，进入本页后直接打开规则详情，
  // 并把左侧选中对齐到规则所属分组；打不开时交给默认选中逻辑选第一组。
  useEffect(() => {
    if (!ruleUid) {
      return
    }
    let active = true
    async function load() {
      try {
        const result = await getAlertRule(ruleUid)
        if (!active) {
          return
        }
        setDetail(result.rule)
        setFailedRuleUid("")
        setParams(
          (prev) => {
            if (prev.get("groupUid")) {
              return prev
            }
            const next = new URLSearchParams(prev)
            next.set("groupUid", result.rule.groupUid)
            return next
          },
          { replace: true }
        )
      } catch {
        // 规则已删除或无权访问时保持列表，仍按默认规则组展示。
        if (active) {
          setFailedRuleUid(ruleUid)
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [ruleUid, session.namespaceUid, setParams])

  // 未指定规则组时默认选中第一组：规则列表、新建规则都依赖 groupUid。
  // 用 replace 写 URL，避免把默认选中记进浏览器历史。
  useEffect(() => {
    if (loading || failed || groupUid || groups.length === 0) {
      return
    }
    if (ruleUid && !deepLinkFailed) {
      return
    }
    const next = new URLSearchParams(params)
    const firstGroup = buildAlertRuleGroupTree(groups)[0]?.uid ?? groups[0].uid
    next.set("groupUid", firstGroup)
    setParams(next, { replace: true })
  }, [
    loading,
    failed,
    groupUid,
    groups,
    ruleUid,
    deepLinkFailed,
    params,
    setParams,
  ])

  // 规则页的附加选择器按当前租户已授权的模块加载：没有对应权限时直接跳过，
  // 避免可选列表的 403 触发全局「无权限」跳转。规则列表本身仍由 alert_rule 权限控制。
  const canReadLevels = session.can("alert_rule:read")
  const canReadSources = session.can("datasource:read")
  // 任一种探测能力开通即可读取目标组；后端在 driver 为空时只返回已授权类型。
  const canReadProbeGroups =
    session.can("probe:read") &&
    authorizedProbeDrivers(session.features).length > 0

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const [levelResult, sourceResult, probeGroupResult] =
          await Promise.all([
            canReadLevels
              ? loadAllPagedItems((page, pageSize) =>
                  listAlertDictionaries({ page, pageSize, type: "ALERT" })
                )
              : Promise.resolve([]),
            canReadSources
              ? loadAllPagedItems((page, pageSize) =>
                  listDatasources({ page, pageSize })
                )
              : Promise.resolve([]),
            canReadProbeGroups
              ? loadAllPagedItems((page, pageSize) =>
                  listProbeTargetGroups({ page, pageSize })
                )
              : Promise.resolve([]),
          ])
        if (!active) {
          return
        }
        setLevels(levelResult)
        setSources(sourceResult)
        setProbeGroups(probeGroupResult)
      } catch {
        if (active) {
          setLevels([])
          setSources([])
          setProbeGroups([])
        }
      }
    }
    void load()
    return () => {
      active = false
    }
  }, [
    session.namespaceUid,
    attempt,
    canReadLevels,
    canReadSources,
    canReadProbeGroups,
  ])

  function setParam(key: string, value: string, replace = false) {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value) {
          next.set(key, value)
        } else {
          next.delete(key)
        }
        return next
      },
      { replace }
    )
  }

  function openRule(item?: AlertRuleItem) {
    setEditingRule(item ?? null)
    setForm(
      item
        ? {
            name: item.name,
            driver: item.driver,
            expr: item.expr,
            labels: labelsFromJSON(item.labels),
            datasourceLabels: parseLabelPairs(item.datasourceLabels),
            probeGroupLabels: parseLabelPairs(item.probeGroupLabels),
            probeIntervalSeconds: item.probeIntervalSeconds || 30,
            probeMetric: item.probeMetric || "UP",
            summary: item.summary,
            description: item.description,
            variables: (item.variables ?? []).map((variable) => ({
              name: variable.name,
              expr: variable.expr,
              description: variable.description ?? "",
            })),
            levels: item.levels.length
              ? item.levels.map((level) => ({
                  condition: level.condition,
                  sample: level.sample,
                  threshold: level.threshold,
                  forSeconds: level.forSeconds,
                  levelUid: level.levelUid,
                }))
              : [{ ...emptyLevel }],
          }
        : defaultRule()
    )
    setError("")
    setFieldErrors({})
    setFormStep(0)
    setRuleOpen(true)
  }

  function openMove(item: AlertRuleItem) {
    setMovingRule(item)
    setMoveGroupUid("")
    setMoveError("")
    setMoveFieldErrors({})
    setMovePending(false)
  }

  async function onMoveRule(event: React.FormEvent) {
    event.preventDefault()
    if (!movingRule) {
      return
    }
    if (!moveGroupUid) {
      setMoveFieldErrors({ groupUid: t("alertRule.moveGroupRequired") })
      return
    }
    if (moveGroupUid === movingRule.groupUid) {
      setMovingRule(null)
      return
    }
    setMovePending(true)
    setMoveError("")
    setMoveFieldErrors({})
    try {
      await moveAlertRule(movingRule.uid, moveGroupUid)
      toast.success(t("alertRule.moveSuccess", { name: movingRule.name }))
      setMovingRule(null)
      setAttempt((value) => value + 1)
    } catch (err) {
      const failure = readFormError(err, t("state.failed"))
      setMoveFieldErrors(failure.fields)
      setMoveError(failure.form)
    } finally {
      setMovePending(false)
    }
  }

  function updateDatasourceLabel(index: number, patch: Partial<LabelPair>) {
    const datasourceLabels = form.datasourceLabels.map((pair, current) =>
      current === index ? { ...pair, ...patch } : pair
    )
    setForm({ ...form, datasourceLabels })
  }

  function updateProbeGroupLabel(index: number, patch: Partial<LabelPair>) {
    const probeGroupLabels = form.probeGroupLabels.map((pair, current) =>
      current === index ? { ...pair, ...patch } : pair
    )
    setForm({ ...form, probeGroupLabels })
  }

  // 按组勾选是可选快捷方式：只写 probe_group 这一条匹配器，保留用户手写的其他条件。
  // 清空勾选表示「同类型全部」——去掉 probe_group 匹配器，后续新增的组也会自动覆盖。
  function selectProbeGroups(names: string[]) {
    const others = form.probeGroupLabels.filter(
      (pair) =>
        pair.key.trim() !== "" && pair.key.trim() !== "probe_group"
    )
    setForm({
      ...form,
      probeGroupLabels: [...others, ...probeGroupNamesMatcher(names)],
    })
  }

  function updateVariable(index: number, patch: Partial<AlertRuleVariable>) {
    setForm({
      ...form,
      variables: form.variables.map((variable, current) =>
        current === index ? { ...variable, ...patch } : variable
      ),
    })
  }

  // 打开详情时先用列表快照立即出内容，再用单条接口刷新；切换规则时不覆盖新详情。
  async function openDetail(item: AlertRuleItem) {
    setDetail(item)
    try {
      const result = await getAlertRule(item.uid)
      setDetail((current) => (current?.uid === item.uid ? result.rule : current))
    } catch {
      // 单条刷新失败时保留列表快照，避免抽屉变成空白。
    }
  }

  async function onSaveGroup(event: React.FormEvent) {
    event.preventDefault()
    const labelsResult = labelsToJSON(groupLabels)
    const errors = collectFieldErrors([
      [
        "name",
        checkField({
          label: t("alertRule.group"),
          value: groupName,
          required: true,
          max: 64,
        }),
      ],
      [
        "labels",
        labelsResult.error ? t(labelErrorKey(labelsResult.error)) : null,
      ],
    ])
    if (hasFieldErrors(errors)) {
      setFieldErrors(errors)
      return
    }
    setPending(true)
    setError("")
    setFieldErrors({})
    try {
      const trimmed = groupName.trim()
      if (editingGroup) {
        await updateAlertRuleGroup(
          editingGroup.uid,
          trimmed,
          groupParentUid,
          labelsResult.json
        )
      } else {
        const created = await createAlertRuleGroup(
          trimmed,
          groupParentUid,
          labelsResult.json
        )
        setParam("groupUid", created.group.uid)
      }
      setGroupOpen(false)
      setEditingGroup(null)
      setAttempt((value) => value + 1)
    } catch (err) {
      const failure = readFormError(err, t("state.failed"))
      setFieldErrors(failure.fields)
      setError(failure.form)
    } finally {
      setPending(false)
    }
  }

  function validateRuleStep(step: number): FieldErrors {
    if (step === 0) {
      const checks: Array<[string, string | null]> = [
        [
          "name",
          checkField({
            label: t("alertRule.name"),
            value: form.name,
            required: true,
            max: 64,
          }),
        ],
        ["driver", requiredField(form.driver, t("alertRule.observation"))],
      ]
      // 探测规则没有查询表达式，改为匹配目标组；查询规则仍要求表达式。
      if (!isProbe) {
        checks.push(["expr", requiredField(form.expr, t("datasource.expr"))])
      }
      const labelsError = labelsToJSON(form.labels).error
      checks.push([
        "labels",
        labelsError ? t(labelErrorKey(labelsError)) : null,
      ])
      return collectFieldErrors(checks)
    }
    if (step === 1) {
      const checks: Array<[string, string | null]> = [
        [
          "summary",
          checkField({
            label: t("alertRule.summary"),
            value: form.summary,
            max: 2000,
          }),
        ],
        [
          "description",
          checkField({
            label: t("alertRule.descriptionField"),
            value: form.description,
            max: 2000,
          }),
        ],
      ]
      // 探测规则隐藏自定义变量，跳过变量相关的全部校验。
      if (!isProbe) {
        if (form.variables.length > maxRuleVariables) {
          checks.push([
            "variables",
            t("alertRule.variableCountExceeded", { max: maxRuleVariables }),
          ])
        }
        // 重名只标后出现的那一行；name 为空时交给 required 报错。
        const seenNames = new Set<string>()
        form.variables.forEach((variable, index) => {
          const name = variable.name.trim()
          const invalidName =
            name !== "" && !ruleVariableNamePattern.test(name)
          const reservedName =
            name !== "" && reservedRuleVariableNames.has(name)
          const duplicateName = name !== "" && seenNames.has(name)
          if (name !== "" && !duplicateName) {
            seenNames.add(name)
          }
          checks.push(
            [
              `variable.${index}.name`,
              requiredField(name, t("alertRule.variableName")),
            ],
            [
              `variable.${index}.name`,
              invalidName ? t("alertRule.variableNameInvalid") : null,
            ],
            [
              `variable.${index}.name`,
              reservedName ? t("alertRule.variableNameReserved") : null,
            ],
            [
              `variable.${index}.name`,
              duplicateName ? t("alertRule.variableNameDuplicate") : null,
            ],
            [
              `variable.${index}.expr`,
              requiredField(variable.expr, t("alertRule.variableExpr")),
            ],
            [
              `variable.${index}.expr`,
              maxLength(
                variable.expr,
                ruleVariableExprMax,
                t("alertRule.variableExprTooLong", {
                  max: ruleVariableExprMax,
                })
              ),
            ],
            [
              `variable.${index}.description`,
              maxLength(
                variable.description,
                ruleVariableDescriptionMax,
                t("alertRule.variableDescriptionTooLong", {
                  max: ruleVariableDescriptionMax,
                })
              ),
            ]
          )
        })
      }
      return collectFieldErrors(checks)
    }
    if (step === 2) {
      const checks: Array<[string, string | null]> = []
      // 探测规则必须选择观测指标；查询规则的指标由表达式隐式决定。
      if (isProbe && !formProbeMetrics.includes(form.probeMetric)) {
        checks.push([
          "probeMetric",
          requiredError(t("alertRule.probeMetric")),
        ])
      }
      if (form.levels.length === 0) {
        checks.push(["levels", requiredError(t("alertRule.levels"))])
        return collectFieldErrors(checks)
      }
      form.levels.forEach((level, index) => {
        checks.push(
          [
            `level.${index}.levelUid`,
            level.levelUid.trim() === "" || level.levelUid === "NONE"
              ? requiredError(t("alertRule.levelLabel"))
              : null,
          ],
          [
            `level.${index}.condition`,
            level.condition.trim() === "" || level.condition === "NONE"
              ? requiredError(t("alertRule.condition"))
              : null,
          ],
          [
            `level.${index}.threshold`,
            requiredField(level.threshold, t("alertRule.threshold")),
          ],
          [
            `level.${index}.sample`,
            level.sample.trim() === "" || level.sample === "NONE"
              ? requiredError(t("alertRule.sample"))
              : null,
          ],
          [
            `level.${index}.forSeconds`,
            !Number.isFinite(level.forSeconds) || level.forSeconds < 0
              ? formatError(t("alertRule.forSeconds"), patternHint("seconds"))
              : null,
          ]
        )
      })
      return collectFieldErrors(checks)
    }
    return {}
  }

  // 后端的变量校验（名字、保留名、重名、数量、语句长度、模板语法）以 400 错误
  // 原文返回，字段路径不固定是 variables[0].name 这种形状。统一识别后落到第二步
  // 的「自定义变量」区域，避免用户只看到一条全局报错却不知道改哪。
  function variableFailureMessage(err: unknown): string {
    if (!(err instanceof ApiError) || err.status !== 400) {
      return ""
    }
    const key = ruleVariableErrorKeys[err.raw.trim()]
    if (key) {
      const vars: Record<string, number> = {}
      if (key === "alertRule.variableCountExceeded") {
        vars.max = maxRuleVariables
      } else if (key === "alertRule.variableExprTooLong") {
        vars.max = ruleVariableExprMax
      } else if (key === "alertRule.variableDescriptionTooLong") {
        vars.max = ruleVariableDescriptionMax
      }
      return t(key, vars)
    }
    const hasVariableField = Object.keys(err.fields).some((key) =>
      key.toLowerCase().includes("variable")
    )
    if (hasVariableField || err.raw.toLowerCase().includes("variable")) {
      return t("alertRule.variablesInvalid")
    }
    return ""
  }

  async function onSaveRule(event: React.FormEvent) {
    event.preventDefault()
    if (!groupUid) {
      return
    }
    const stepErrors = [0, 1, 2].map(validateRuleStep)
    const errors = stepErrors.reduce<FieldErrors>(
      (all, current) => ({ ...all, ...current }),
      {}
    )
    if (hasFieldErrors(errors)) {
      setFieldErrors(errors)
      setError("")
      const firstInvalidStep = stepErrors.findIndex(hasFieldErrors)
      if (firstInvalidStep >= 0) {
        setFormStep(firstInvalidStep)
      }
      return
    }
    setPending(true)
    setError("")
    setFieldErrors({})
    try {
      // 探测规则忽略查询侧的表达式 / 数据源匹配 / 自定义变量，保存时归一为空。
      const body: SaveAlertRuleParams = {
        groupUid,
        name: form.name.trim(),
        driver: form.driver,
        labels: labelsToJSON(form.labels).json,
        summary: form.summary,
        description: form.description,
        levels: form.levels,
        expr: isProbe ? "" : form.expr,
        datasourceLabels: isProbe
          ? ""
          : serializeLabelPairs(form.datasourceLabels),
        variables: isProbe
          ? []
          : form.variables.map((variable) => ({
              name: variable.name.trim(),
              expr: variable.expr.trim(),
              description: variable.description.trim(),
            })),
        probeGroupLabels: isProbe
          ? serializeLabelPairs(form.probeGroupLabels)
          : "",
        probeIntervalSeconds: isProbe ? form.probeIntervalSeconds : 0,
        probeMetric: isProbe ? form.probeMetric : "",
      }
      if (editingRule) {
        await updateAlertRule({ ...body, uid: editingRule.uid })
      } else {
        await createAlertRule(body)
      }
      setRuleOpen(false)
      setAttempt((value) => value + 1)
    } catch (err) {
      const failure = readFormError(err, t("state.failed"))
      // 服务端模板语法校验只返回整体错误，映射到第二步对应字段。
      const templateField = failure.form.includes("summary template")
        ? "summary"
        : failure.form.includes("description template")
          ? "description"
          : ""
      if (templateField) {
        setFieldErrors({ [templateField]: t("alertRule.templateInvalid") })
        setError("")
        setFormStep(1)
        return
      }
      const variableError = variableFailureMessage(err)
      if (variableError) {
        setFieldErrors({ variables: variableError })
        setError("")
        setFormStep(1)
        return
      }
      setFieldErrors(failure.fields)
      setError(failure.form)
    } finally {
      setPending(false)
    }
  }

  async function runConfirm() {
    if (!confirm) {
      return
    }
    setPending(true)
    setConfirmError("")
    try {
      if (confirm.kind === "group" && confirm.action === "delete") {
        await deleteAlertRuleGroup(confirm.uid)
        if (groupUid === confirm.uid) {
          setParam("groupUid", "")
        }
      } else if (confirm.kind === "group") {
        await updateAlertRuleGroupStatus(confirm.uid, "DISABLED")
      } else if (confirm.action === "delete") {
        await deleteAlertRule(confirm.uid)
      } else {
        await updateAlertRuleStatus(confirm.uid, "DISABLED")
      }
      setConfirm(null)
      setAttempt((value) => value + 1)
    } catch (err) {
      const failure = readFormError(err, t("state.failed"))
      setConfirmError(failure.form)
    } finally {
      setPending(false)
    }
  }

  function ruleActions(item: AlertRuleItem): RowAction[] {
    if (!canWrite) {
      return []
    }
    return [
      { key: "edit", label: t("action.edit"), onSelect: () => openRule(item) },
      {
        key: "move",
        label: t("action.move"),
        onSelect: () => openMove(item),
      },
      item.status === "ACTIVE"
        ? {
            key: "disable",
            label: t("action.disable"),
            destructive: true,
            onSelect: () => askConfirm("rule", "disable", item.uid),
          }
        : {
            key: "enable",
            label: t("action.enable"),
            onSelect: () =>
              void updateAlertRuleStatus(item.uid, "ACTIVE").then(() =>
                setAttempt((value) => value + 1)
              ),
          },
      {
        key: "delete",
        label: t("action.delete"),
        destructive: true,
        onSelect: () => askConfirm("rule", "delete", item.uid),
      },
    ]
  }

  const groupTree = useMemo(() => buildAlertRuleGroupTree(groups), [groups])
  const groupFlat = useMemo(
    () => flattenAlertRuleGroupTree(groupTree),
    [groupTree]
  )
  const visibleGroupUids = useMemo(
    () => visibleAlertRuleGroupUids(groupTree, groupSearch),
    [groupTree, groupSearch]
  )
  // 编辑时不能把组挂到自己或后代下面；移动子树后也不能超过 3 级。
  const parentOptions = useMemo(() => {
    const excluded = editingGroup
      ? alertRuleGroupDescendantUids(groupTree, editingGroup.uid)
      : new Set<string>()
    const editedNode = editingGroup
      ? groupFlat.find((node) => node.uid === editingGroup.uid)
      : undefined
    const subtreeHeight = editedNode
      ? alertRuleGroupSubtreeHeight(editedNode)
      : 1
    return groupFlat.filter(
      (node) =>
        !excluded.has(node.uid) && node.depth + subtreeHeight <= 3
    )
  }, [editingGroup, groupFlat, groupTree])

  const ruleTypeLabel =
    ruleType === "query"
      ? t("alertRule.ruleTypeQuery")
      : ruleType === "probe"
        ? t("alertRule.ruleTypeProbe")
        : t("alertRule.ruleTypeAll")
  const ruleChips: FilterChip[] = []
  if (ruleName) {
    ruleChips.push({
      key: "ruleName",
      label: `${t("alertRule.name")}: ${ruleName}`,
      onRemove: () => removeRuleFilter("ruleName"),
    })
  }
  if (ruleType) {
    ruleChips.push({
      key: "ruleType",
      label: `${t("alertRule.observation")}: ${ruleTypeLabel}`,
      onRemove: () => removeRuleFilter("ruleType"),
    })
  }

  function removeRuleFilter(key: "ruleName" | "ruleType") {
    const next = new URLSearchParams(params)
    next.delete(key)
    next.set("rulePage", "1")
    setParams(next)
  }

  function applyRuleFilters() {
    const next = new URLSearchParams(params)
    const name = ruleDraft.name.trim()
    if (name) {
      next.set("ruleName", name)
    } else {
      next.delete("ruleName")
    }
    if (ruleDraft.ruleType) {
      next.set("ruleType", ruleDraft.ruleType)
    } else {
      next.delete("ruleType")
    }
    next.set("rulePage", "1")
    setParams(next)
    setRuleFiltersOpen(false)
  }

  function clearRuleFilters() {
    const next = new URLSearchParams(params)
    next.delete("ruleName")
    next.delete("ruleType")
    next.set("rulePage", "1")
    setParams(next)
    resetRuleDraft()
  }

  function toggleGroup(uid: string) {
    setCollapsedGroupUids((current) => {
      const next = new Set(current)
      if (next.has(uid)) {
        next.delete(uid)
      } else {
        next.add(uid)
      }
      return next
    })
  }

  function openCreateGroup(parentUid = "") {
    setEditingGroup(null)
    setGroupName("")
    setGroupParentUid(parentUid)
    setGroupLabels([])
    setError("")
    setFieldErrors({})
    setGroupOpen(true)
  }

  function openEditGroup(item: AlertRuleGroupItem) {
    setEditingGroup(item)
    setGroupName(item.name)
    setGroupParentUid(item.parentUid ?? "")
    setGroupLabels(labelsFromJSON(item.labels ?? "{}"))
    setError("")
    setFieldErrors({})
    setGroupOpen(true)
  }

  function renderGroupNode(node: AlertRuleGroupNode): ReactNode {
    if (!visibleGroupUids.has(node.uid)) {
      return null
    }
    const hasChildren = node.children.length > 0
    const expanded =
      groupSearch.trim() !== "" || !collapsedGroupUids.has(node.uid)
    const selected = node.uid === groupUid
    return (
      <div key={node.uid} className="grid gap-1">
        <div
          className="flex min-w-0 items-center gap-1"
          style={{ paddingLeft: `${(node.depth - 1) * 16}px` }}
        >
          {hasChildren ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-6 shrink-0"
              aria-label={node.name}
              aria-expanded={expanded}
              onClick={() => toggleGroup(node.uid)}
            >
              {expanded ? (
                <ChevronDown aria-hidden="true" />
              ) : (
                <ChevronRight aria-hidden="true" />
              )}
            </Button>
          ) : (
            <span className="size-6 shrink-0" aria-hidden="true" />
          )}
          <Button
            variant={selected ? "secondary" : "ghost"}
            className="h-auto min-w-0 flex-1 justify-start overflow-hidden px-2 py-1.5"
            onClick={() => setParam("groupUid", node.uid)}
            title={node.name}
          >
            <span className="flex w-full min-w-0 items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-left">
                {node.name}
              </span>
              <StatusBadge value={node.status} />
            </span>
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 shrink-0"
                aria-label={t("action.more")}
              >
                <EllipsisVertical />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => setGroupDetail(node)}>
                {t("action.detail")}
              </DropdownMenuItem>
              {canWrite && node.depth < 3 ? (
                <DropdownMenuItem onSelect={() => openCreateGroup(node.uid)}>
                  {t("alertRule.createChildGroup")}
                </DropdownMenuItem>
              ) : null}
              {canWrite ? (
                <DropdownMenuItem onSelect={() => openEditGroup(node)}>
                  {t("action.edit")}
                </DropdownMenuItem>
              ) : null}
              {canWrite && node.status !== "ACTIVE" ? (
                <DropdownMenuItem
                  onSelect={() => {
                    void updateAlertRuleGroupStatus(node.uid, "ACTIVE").then(
                      () => setAttempt((value) => value + 1)
                    )
                  }}
                >
                  {t("action.enable")}
                </DropdownMenuItem>
              ) : null}
              {canWrite ? <DropdownMenuSeparator /> : null}
              {canWrite && node.status === "ACTIVE" ? (
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => askConfirm("group", "disable", node.uid)}
                >
                  {t("action.disable")}
                </DropdownMenuItem>
              ) : null}
              {canWrite ? (
                <DropdownMenuItem
                  variant="destructive"
                  onSelect={() => askConfirm("group", "delete", node.uid)}
                >
                  {t("action.delete")}
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {hasChildren && expanded
          ? node.children.map((child) => renderGroupNode(child))
          : null}
      </div>
    )
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col gap-6">
      <PageHeader
        title={t("alertRule.title")}
        description={t("alertRule.description")}
      />
      <div className="grid min-h-0 min-w-0 flex-1 gap-6 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
        <div className="flex min-h-0 min-w-0 flex-col gap-4">
          {canWrite ? (
            <Button onClick={() => openCreateGroup()}>
              {t("alertRule.createGroup")}
            </Button>
          ) : null}
          <ListFrame
            total={groups.length}
            page={1}
            pageSize={Math.max(groups.length, 1)}
            showPager={false}
            onPrev={() => undefined}
            onNext={() => undefined}
            onRefresh={() => setAttempt((value) => value + 1)}
            refreshing={loading}
          >
            <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
              <div className="relative shrink-0">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  className="pl-9"
                  value={groupSearch}
                  placeholder={t("alertRule.groupSearchPlaceholder")}
                  aria-label={t("alertRule.groupSearchPlaceholder")}
                  onChange={(event) => setGroupSearch(event.target.value)}
                />
              </div>
              {loading ? (
                <p className="text-sm text-muted-foreground">
                  {t("state.loading")}
                </p>
              ) : null}
              {!loading && failed ? (
                <div className="flex items-center gap-2">
                  <p className="text-sm text-destructive">
                    {loadError || t("state.failed")}
                  </p>
                  <Button
                    variant="outline"
                    onClick={() => setAttempt((value) => value + 1)}
                  >
                    {t("action.retry")}
                  </Button>
                </div>
              ) : null}
              {!loading && !failed && groups.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("alertRule.groupEmpty")}
                </p>
              ) : null}
              {!loading &&
              !failed &&
              groups.length > 0 &&
              visibleGroupUids.size === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("alertRule.groupSearchEmpty")}
                </p>
              ) : null}
              <div className="min-h-0 min-w-0 flex-1 content-start overflow-x-hidden overflow-y-auto">
                {groupTree.map((node) => renderGroupNode(node))}
              </div>
            </div>
          </ListFrame>
        </div>
        <div className="flex min-h-0 flex-col gap-4">
          {!groupUid ? (
            <p className="text-sm text-muted-foreground">
              {t("alertRule.pickGroup")}
            </p>
          ) : null}
          {groupUid && canWrite ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button onClick={() => openRule()}>{t("action.create")}</Button>
            </div>
          ) : null}
          {groupUid ? (
            <ListFilter
              id="alert-rule-filters"
              open={ruleFiltersOpen}
              onOpenChange={setRuleFiltersOpen}
              chips={ruleChips}
              onClearAll={clearRuleFilters}
              onClear={clearRuleFilters}
              appliedCount={ruleChips.length}
              dirty={ruleDirty}
              onApply={applyRuleFilters}
            >
              <Field className="min-w-0 w-full max-w-[500px] flex-1 basis-56">
                <FieldLabel
                  htmlFor="alert-rule-filter-name"
                  className="text-xs text-muted-foreground"
                >
                  {t("alertRule.name")}
                </FieldLabel>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    id="alert-rule-filter-name"
                    className="pl-9"
                    value={ruleDraft.name}
                    placeholder={t("alertRule.namePlaceholder")}
                    onChange={(event) =>
                      updateRuleDraft("name", event.target.value)
                    }
                  />
                </div>
              </Field>
              <Field className="min-w-0">
                <FieldLabel
                  htmlFor="alert-rule-filter-type"
                  className="text-xs text-muted-foreground"
                >
                  {t("alertRule.observation")}
                </FieldLabel>
                <Tabs
                  value={ruleDraft.ruleType || "all"}
                  onValueChange={(value) =>
                    updateRuleDraft(
                      "ruleType",
                      value === "all" ? "" : value
                    )
                  }
                >
                  <TabsList
                    id="alert-rule-filter-type"
                    aria-label={t("alertRule.observation")}
                  >
                    <TabsTrigger value="all">
                      {t("alertRule.ruleTypeAll")}
                    </TabsTrigger>
                    <TabsTrigger value="query">
                      {t("alertRule.ruleTypeQuery")}
                    </TabsTrigger>
                    {canCreateProbeRule ? (
                      <TabsTrigger value="probe">
                        {t("alertRule.ruleTypeProbe")}
                      </TabsTrigger>
                    ) : null}
                  </TabsList>
                </Tabs>
              </Field>
            </ListFilter>
          ) : null}
          <ListFrame
            total={ruleTotal}
            page={rulePage}
            pageSize={rulePageSize}
            showPager={Boolean(groupUid) && rules.length > 0}
            onPrev={() =>
              setParam("rulePage", String(Math.max(1, rulePage - 1)))
            }
            onNext={() => setParam("rulePage", String(rulePage + 1))}
            onRefresh={() => setAttempt((value) => value + 1)}
          >
            {groupUid && rules.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("alertRule.empty")}
              </p>
            ) : null}
            {rules.length > 0 ? (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("alertRule.name")}</TableHead>
                    <TableHead>{t("alertRule.observation")}</TableHead>
                    <TableHead>{t("datasource.driver")}</TableHead>
                    <TableStatusHead>{t("namespace.status")}</TableStatusHead>
                    <TableActionsHead>{t("action.actions")}</TableActionsHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rules.map((item) => (
                    <TableRow key={item.uid}>
                      <TableCell>{item.name}</TableCell>
                      <TableCell className="max-w-[28rem] min-w-[16rem] align-top">
                        {isProbeDriver(item.driver) ? (
                          <ProbeTargetMatchCell
                            groups={probeGroups}
                            driver={item.driver}
                            matchers={item.probeGroupLabels}
                          />
                        ) : (
                          <AlertRuleExpr
                            expr={item.expr}
                            levels={item.levels}
                            maxHeightClass="max-h-24"
                          />
                        )}
                      </TableCell>
                      <TableCell><StatusBadge value={item.driver} /></TableCell>
                      <TableCell><StatusBadge value={item.status} /></TableCell>
                      <TableCell>
                        <RowActions nowrap
                          detailLabel={t("action.detail")}
                          moreLabel={t("action.more")}
                          onDetail={() => void openDetail(item)}
                          actions={ruleActions(item)}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : null}
          </ListFrame>
        </div>
      </div>
      <Dialog open={groupOpen} onOpenChange={setGroupOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingGroup ? t("action.edit") : t("alertRule.createGroup")}
            </DialogTitle>
          </DialogHeader>
          <form noValidate className="flex min-h-0 flex-1 flex-col gap-4" onSubmit={onSaveGroup}>
            <DialogBody className="grid gap-4">
              <FormField
                label={t("alertRule.group")}
                htmlFor="group-name"
                required
                error={fieldErrors.name}
              >
                <Input
                  id="group-name"
                  value={groupName}
                  maxLength={64}
                  placeholder={t("alertRule.groupPlaceholder")}
                  onChange={(event) => setGroupName(event.target.value)}
                  required
                />
              </FormField>
              <FormField
                label={t("alertRule.parentGroup")}
                htmlFor="group-parent"
              >
                <Select
                  value={groupParentUid || "ROOT"}
                  onValueChange={(value) =>
                    setGroupParentUid(value === "ROOT" ? "" : value)
                  }
                >
                  <SelectTrigger id="group-parent" className="w-full">
                    <SelectValue placeholder={t("alertRule.rootGroup")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ROOT">
                      {t("alertRule.rootGroup")}
                    </SelectItem>
                    {parentOptions.map((node) => (
                      <SelectItem key={node.uid} value={node.uid}>
                        {`${"— ".repeat(node.depth - 1)}${node.name}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField
                label={t("alertRule.labels")}
                htmlFor="group-labels"
                error={fieldErrors.labels}
              >
                <LabelEditor
                  labels={groupLabels}
                  idPrefix="group-labels"
                  onChange={setGroupLabels}
                />
              </FormField>
            </DialogBody>
            <DialogFooter>
              <Button type="submit" disabled={pending}>
                {t("action.save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={ruleOpen} onOpenChange={setRuleOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {editingRule ? t("action.edit") : t("action.create")}
            </DialogTitle>
          </DialogHeader>
          <StepForm
            step={formStep}
            stepCount={3}
            pending={pending}
            error={error}
            fieldsClassName="sm:grid-cols-2"
            onBack={() => setFormStep((value) => Math.max(0, value - 1))}
            onNext={() => {
              const errors = validateRuleStep(formStep)
              if (hasFieldErrors(errors)) {
                setFieldErrors(errors)
                setError("")
                return
              }
              setError("")
              setFieldErrors({})
              setFormStep((value) => Math.min(2, value + 1))
            }}
            onSubmit={onSaveRule}
          >
            {formStep === 0 ? (
              <>
                <FormField
                  label={t("alertRule.name")}
                  htmlFor="rule-name"
                  className="sm:col-span-full"
                  required
                  error={fieldErrors.name}
                >
                  <Input
                    id="rule-name"
                    value={form.name}
                    maxLength={64}
                    placeholder={t("alertRule.namePlaceholder")}
                    onChange={(event) =>
                      setForm({ ...form, name: event.target.value })
                    }
                    required
                  />
                </FormField>
                <FormField
                  label={t("datasource.driver")}
                  required
                  error={fieldErrors.driver}
                >
                  <Select
                    value={form.driver}
                    onValueChange={(value) => {
                      if (value === form.driver) {
                        return
                      }
                      // 切换驱动后旧匹配键/值可能不再被任何数据源或目标组上报，继续保留会保存出永不命中的条件。
                      const nextIsProbe = isProbeDriver(value)
                      const nextMetrics = probeMetricsForDriver(value)
                      const clearsMatchers =
                        form.datasourceLabels.length > 0 ||
                        form.probeGroupLabels.length > 0
                      setForm({
                        ...form,
                        driver: value,
                        datasourceLabels:
                          nextIsProbe || form.datasourceLabels.length > 0
                            ? []
                            : form.datasourceLabels,
                        // 不同探测类型的目标组标签互不通用，切换后清空，避免留下
                        // 只匹配另一种类型目标组的条件。
                        probeGroupLabels: [],
                        // 观测指标随探测类型变化：当前指标不再适用时回落到 UP。
                        probeMetric: nextMetrics.includes(form.probeMetric)
                          ? form.probeMetric
                          : "UP",
                      })
                      if (clearsMatchers) {
                        toast(t("alertRule.datasourceLabelsCleared"))
                      }
                    }}
                  >
                    <SelectTrigger aria-label={t("datasource.driver")}>
                      <SelectValue
                        placeholder={t("datasource.driverPlaceholder")}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {drivers
                        .filter((item) => allowedDrivers.includes(item))
                        .map((item) => (
                        <SelectItem key={item} value={item}>
                          {enumLabel(t, item)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
                {isProbe ? (
                  <div className="grid min-w-0 gap-2 sm:col-span-full">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium">
                        {t("alertRule.probeGroupLabels")}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          setForm({
                            ...form,
                            probeGroupLabels: [
                              ...form.probeGroupLabels,
                              { key: "", value: "" },
                            ],
                          })
                        }
                      >
                        {t("alertRule.addProbeGroupLabel")}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("alertRule.probeGroupLabelsHint")}
                    </p>
                    <KeyValueRowLabels
                      keyLabel={t("label.key")}
                      valueLabel={t("label.value")}
                    />
                    {form.probeGroupLabels.map((pair, index) => {
                      // 编辑旧规则时，历史键/值可能已不在当前候选里；保留为可选项，保存时不会丢数据。
                      const keyOptions =
                        pair.key === "" ||
                        probeMatchKeyOptions.some(
                          (option) => option.value === pair.key
                        )
                          ? probeMatchKeyOptions
                          : [
                              ...probeMatchKeyOptions,
                              { value: pair.key, label: pair.key },
                            ]
                      const values = [
                        ...new Set([
                          ...probeTargetMatchValues(
                            probeGroups,
                            form.driver,
                            pair.key
                          ),
                          ...catalogValues(pair.key),
                        ]),
                      ]
                      const valueOptions = values.map((value) => ({
                        value,
                        label: value,
                      }))
                      if (pair.value !== "" && !values.includes(pair.value)) {
                        valueOptions.push({
                          value: pair.value,
                          label: pair.value,
                        })
                      }
                      return (
                        <div key={index} className="grid gap-2 sm:grid-cols-2">
                          <SearchableSelect
                            ariaLabel={t("alertRule.probeGroupLabelKeyAria")}
                            value={pair.key}
                            options={keyOptions}
                            placeholder={t(
                              "alertRule.probeGroupLabelKeyPlaceholder"
                            )}
                            searchPlaceholder={t(
                              "alertRule.probeGroupLabelKeySearch"
                            )}
                            emptyText={t("alertRule.probeGroupLabelKeyEmpty")}
                            allowCustom
                            customLabel={(value) =>
                              t("alertRule.customKey", { value })
                            }
                            customHint={t("alertRule.customKeyHint")}
                            clearLabel={t("alertRule.probeGroupLabelClear")}
                            onChange={(key) => {
                              if (key === pair.key) {
                                return
                              }
                              const nextValues = [
                                ...new Set([
                                  ...probeTargetMatchValues(
                                    probeGroups,
                                    form.driver,
                                    key
                                  ),
                                  ...catalogValues(key),
                                ]),
                              ]
                              updateProbeGroupLabel(index, {
                                key,
                                value: nextValues.includes(pair.value)
                                  ? pair.value
                                  : "",
                              })
                            }}
                          />
                          <SearchableSelect
                            ariaLabel={t("alertRule.probeGroupLabelValueAria")}
                            value={pair.value}
                            options={valueOptions}
                            allowCustom
                            customLabel={(value) =>
                              t("alertRule.probeGroupLabelCustomValue", {
                                value,
                              })
                            }
                            customHint={t(
                              "alertRule.probeGroupLabelCustomHint"
                            )}
                            placeholder={t(
                              "alertRule.probeGroupLabelValuePlaceholder"
                            )}
                            searchPlaceholder={t(
                              "alertRule.probeGroupLabelValueSearch"
                            )}
                            emptyText={t(
                              "alertRule.probeGroupLabelValueEmpty"
                            )}
                            clearLabel={t("alertRule.probeGroupLabelClear")}
                            onChange={(value) =>
                              updateProbeGroupLabel(index, { value })
                            }
                          />
                        </div>
                      )
                    })}
                    <div className="grid gap-2 rounded-lg border bg-muted/10 p-3">
                      <div className="grid gap-1">
                        <span className="text-sm font-medium">
                          {t("alertRule.probeGroupSelect")}
                        </span>
                        <span className="text-xs text-muted-foreground">
                          {t("alertRule.probeGroupSelectHint")}
                        </span>
                      </div>
                      <MultiSelect
                        values={selectedProbeGroupNames}
                        options={probeGroupOptions}
                        onChange={selectProbeGroups}
                        placeholder={t(
                          "alertRule.probeGroupSelectPlaceholder"
                        )}
                        searchPlaceholder={t("multiSelect.searchPlaceholder")}
                        emptyText={t("alertRule.probeGroupSelectEmpty")}
                        allLabel={t("multiSelect.all")}
                        clearLabel={t("alertRule.probeGroupSelectClear")}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("alertRule.probeMatchPreview", {
                        groups: probeMatchPreview.groups,
                        targets: probeMatchPreview.targets,
                      })}
                    </p>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <FormField
                        label={t("alertRule.probeInterval")}
                        hint={t("alertRule.probeIntervalHint")}
                        error={fieldErrors.probeIntervalSeconds}
                      >
                        <Select
                          value={String(form.probeIntervalSeconds)}
                          onValueChange={(value) =>
                            setForm({
                              ...form,
                              probeIntervalSeconds: Number(value),
                            })
                          }
                        >
                          <SelectTrigger
                            aria-label={t("alertRule.probeInterval")}
                          >
                            <SelectValue
                              placeholder={t("alertRule.probeInterval")}
                            />
                          </SelectTrigger>
                          <SelectContent>
                            {probeIntervals.map((seconds) => (
                              <SelectItem
                                key={seconds}
                                value={String(seconds)}
                              >
                                {t("alertRule.probeIntervalValue", {
                                  seconds,
                                })}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </FormField>
                      <FormField
                        label={t("alertRule.probeExecutor")}
                        hint={t("alertRule.probeExecutorHint")}
                      >
                        <div className="flex h-8 items-center rounded-md border border-input bg-muted/40 px-2.5 text-sm text-muted-foreground">
                          {t("alertRule.probeExecutorCluster")}
                        </div>
                      </FormField>
                    </div>
                    {levelForSeconds > 0 ? (
                      <p className="text-xs text-muted-foreground">
                        {t("alertRule.probeIntervalForHint", {
                          seconds: levelForSeconds,
                          count: Math.max(
                            1,
                            Math.round(
                              levelForSeconds / (form.probeIntervalSeconds || 30)
                            )
                          ),
                        })}
                      </p>
                    ) : null}
                  </div>
                ) : (
                <div className="grid gap-2 sm:col-span-full">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">
                      {t("alertRule.datasourceLabels")}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setForm({
                          ...form,
                          datasourceLabels: [
                            ...form.datasourceLabels,
                            { key: "", value: "" },
                          ],
                        })
                      }
                    >
                      {t("alertRule.addDatasourceLabel")}
                    </Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {t("alertRule.datasourceLabelsHint")}
                  </p>
                  <KeyValueRowLabels
                    keyLabel={t("label.key")}
                    valueLabel={t("label.value")}
                  />
                  {form.datasourceLabels.map((pair, index) => {
                    // 编辑旧规则时，历史键/值可能已不在当前候选里；保留为可选项，保存时不会丢数据。
                    const keyOptions =
                      pair.key === "" ||
                      datasourceMatchKeyOptions.some(
                        (option) => option.value === pair.key
                      )
                        ? datasourceMatchKeyOptions
                        : [
                            ...datasourceMatchKeyOptions,
                            { value: pair.key, label: pair.key },
                          ]
                    const values = [
                      ...new Set([
                        ...datasourceMatchValues(
                          sources,
                          form.driver,
                          pair.key
                        ),
                        ...catalogValues(pair.key),
                      ]),
                    ]
                    const valueOptions = values.map((value) => ({
                      value,
                      label: value,
                    }))
                    if (pair.value !== "" && !values.includes(pair.value)) {
                      valueOptions.push({
                        value: pair.value,
                        label: pair.value,
                      })
                    }
                    return (
                      <div key={index} className="grid gap-2 sm:grid-cols-2">
                        <SearchableSelect
                          ariaLabel={t("alertRule.datasourceLabelKeyAria")}
                          value={pair.key}
                          options={keyOptions}
                          placeholder={t(
                            "alertRule.datasourceLabelKeyPlaceholder"
                          )}
                          searchPlaceholder={t(
                            "alertRule.datasourceLabelKeySearch"
                          )}
                          emptyText={t("alertRule.datasourceLabelKeyEmpty")}
                          allowCustom
                          customLabel={(value) =>
                            t("alertRule.customKey", { value })
                          }
                          customHint={t("alertRule.customKeyHint")}
                          clearLabel={t("alertRule.datasourceLabelClear")}
                          onChange={(key) => {
                            // 重新选中同一个键不算变更，避免丢掉编辑态里保留的值。
                            if (key === pair.key) {
                              return
                            }
                            const nextValues = [
                              ...new Set([
                                ...datasourceMatchValues(
                                  sources,
                                  form.driver,
                                  key
                                ),
                                ...catalogValues(key),
                              ]),
                            ]
                            updateDatasourceLabel(index, {
                              key,
                              value: nextValues.includes(pair.value)
                                ? pair.value
                                : "",
                            })
                          }}
                        />
                        <SearchableSelect
                          ariaLabel={t("alertRule.datasourceLabelValueAria")}
                          value={pair.value}
                          options={valueOptions}
                          allowCustom
                          customLabel={(value) =>
                            t("alertRule.datasourceLabelCustomValue", { value })
                          }
                          customHint={t("alertRule.datasourceLabelCustomHint")}
                          placeholder={t(
                            "alertRule.datasourceLabelValuePlaceholder"
                          )}
                          searchPlaceholder={t(
                            "alertRule.datasourceLabelValueSearch"
                          )}
                          emptyText={t("alertRule.datasourceLabelValueEmpty")}
                          clearLabel={t("alertRule.datasourceLabelClear")}
                          onChange={(value) =>
                            updateDatasourceLabel(index, { value })
                          }
                        />
                      </div>
                    )
                  })}
                  <p className="text-xs text-muted-foreground">
                    {t("alertRule.datasourceMatchPreview", {
                      count: matchDatasourceCount(
                        sources,
                        form.driver,
                        form.datasourceLabels
                      ),
                    })}
                  </p>
                </div>
                )}
                {!isProbe ? (
                <FormField
                  label={t("datasource.expr")}
                  htmlFor="rule-expr"
                  hint={
                    form.driver === "LOGS_LOKI"
                      ? t("datasource.lokiMetricExprHint")
                      : form.driver === "LOGS_VLOGS"
                        ? t("datasource.vlogsMetricExprHint")
                        : form.driver === "LOGS_ELASTICSEARCH"
                          ? t("datasource.esExprHint")
                          : form.driver === "METRICS_VICTORIA_METRICS"
                            ? t("datasource.vmExprHint")
                            : t("datasource.exprHint")
                  }
                  className="sm:col-span-full"
                  error={fieldErrors.expr}
                >
                  {form.driver === "LOGS_LOKI" ? (
                    <LogQLEditor
                      value={form.expr}
                      datasourceUid={matchedUid}
                      placeholder={exprPlaceholder}
                      onChange={(value) => setForm({ ...form, expr: value })}
                    />
                  ) : form.driver === "LOGS_VLOGS" ? (
                    <LogsQLEditor
                      value={form.expr}
                      datasourceUid={matchedUid}
                      placeholder={exprPlaceholder}
                      onChange={(value) => setForm({ ...form, expr: value })}
                    />
                  ) : (
                    <PromQLEditor
                      value={form.expr}
                      variant={
                        form.driver === "LOGS_ELASTICSEARCH" ? "json" : "promql"
                      }
                      datasourceUid={matchedUid}
                      placeholder={exprPlaceholder}
                      onChange={(value) => setForm({ ...form, expr: value })}
                    />
                  )}
                </FormField>
                ) : null}
                <FormField
                  label={t("alertRule.labels")}
                  htmlFor="rule-labels"
                  hint={t("alertRule.labelsHint")}
                  className="sm:col-span-full"
                  error={fieldErrors.labels}
                >
                  <LabelEditor
                    labels={form.labels}
                    idPrefix="rule-labels"
                    onChange={(labels) => setForm({ ...form, labels })}
                  />
                </FormField>
              </>
            ) : null}
            {formStep === 1 ? (
              <>
                <FormField
                  label={t("alertRule.summary")}
                  hint={t("alertRule.summaryHint")}
                  className="sm:col-span-full"
                  error={fieldErrors.summary}
                >
                  <TemplateEditor
                    value={form.summary}
                    singleLine
                    scope="alert"
                    datasourceUid={matchedUid}
                    datasourceDriver={form.driver}
                    expression={form.expr}
                    labelKeys={labelKeys}
                    variableNames={variableNames}
                    placeholder={t("alertRule.summaryPlaceholder")}
                    ariaLabel={t("alertRule.summary")}
                    onChange={(value) => setForm({ ...form, summary: value })}
                  />
                </FormField>
                <FormField
                  label={t("alertRule.descriptionField")}
                  hint={t("alertRule.descriptionHint")}
                  className="sm:col-span-full"
                  error={fieldErrors.description}
                >
                  <TemplateEditor
                    value={form.description}
                    height={160}
                    scope="alert"
                    datasourceUid={matchedUid}
                    datasourceDriver={form.driver}
                    expression={form.expr}
                    labelKeys={labelKeys}
                    variableNames={variableNames}
                    placeholder={t("alertRule.descriptionPlaceholder")}
                    ariaLabel={t("alertRule.descriptionField")}
                    onChange={(value) =>
                      setForm({ ...form, description: value })
                    }
                  />
                </FormField>
                {isProbe ? (
                  <div className="grid gap-2 rounded-lg border border-dashed p-3 sm:col-span-full">
                    <p className="text-sm text-muted-foreground">
                      {t("alertRule.probeNoVariables")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t("alertRule.probeDatasourceHint")}
                    </p>
                  </div>
                ) : (
                <FormField
                  label={t("alertRule.variables")}
                  description={t("alertRule.variablesHint")}
                  className="sm:col-span-full"
                  error={fieldErrors.variables}
                  actions={
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={form.variables.length >= maxRuleVariables}
                      onClick={() =>
                        setForm({
                          ...form,
                          variables: [
                            ...form.variables,
                            { ...emptyVariable },
                          ],
                        })
                      }
                    >
                      {t("alertRule.addVariable")}
                    </Button>
                  }
                >
                  {variableExample ? (
                    <p className="font-mono text-xs break-all text-muted-foreground">
                      {variableExample}
                    </p>
                  ) : null}
                  {form.variables.length === 0 ? (
                    <p className="text-xs text-muted-foreground">
                      {t("alertRule.variablesEmpty")}
                    </p>
                  ) : null}
                  {form.variables.map((variable, index) => (
                    <div
                      key={index}
                      className="grid min-w-0 gap-3 rounded-lg border p-3"
                    >
                      <div className="flex items-start gap-2">
                        <div className="grid min-w-0 flex-1 gap-3 sm:grid-cols-2">
                          <FormField
                            label={t("alertRule.variableName")}
                            htmlFor={`rule-variable-name-${index}`}
                            hint={t("alertRule.variableNameHint")}
                            required
                            error={fieldErrors[`variable.${index}.name`]}
                          >
                            <Input
                              id={`rule-variable-name-${index}`}
                              value={variable.name}
                              maxLength={ruleVariableNameMax}
                              placeholder={t(
                                "alertRule.variableNamePlaceholder"
                              )}
                              onChange={(event) =>
                                updateVariable(index, {
                                  name: event.target.value,
                                })
                              }
                            />
                          </FormField>
                          <FormField
                            label={t("alertRule.variableDescription")}
                            htmlFor={`rule-variable-description-${index}`}
                            error={
                              fieldErrors[`variable.${index}.description`]
                            }
                          >
                            <Input
                              id={`rule-variable-description-${index}`}
                              value={variable.description}
                              maxLength={ruleVariableDescriptionMax}
                              placeholder={t(
                                "alertRule.variableDescriptionPlaceholder"
                              )}
                              onChange={(event) =>
                                updateVariable(index, {
                                  description: event.target.value,
                                })
                              }
                            />
                          </FormField>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="mt-6 shrink-0"
                          aria-label={t("alertRule.removeVariable")}
                          onClick={() =>
                            setForm({
                              ...form,
                              variables: form.variables.filter(
                                (_, current) => current !== index
                              ),
                            })
                          }
                        >
                          <Trash2 />
                        </Button>
                      </div>
                      <FormField
                        label={t("alertRule.variableExpr")}
                        hint={variableExprHint}
                        required
                        error={fieldErrors[`variable.${index}.expr`]}
                      >
                        <TemplateEditor
                          value={variable.expr}
                          height={96}
                          scope="alert"
                          datasourceUid={matchedUid}
                          datasourceDriver={form.driver}
                          expression={form.expr}
                          labelKeys={labelKeys}
                          placeholder={variableExprPlaceholder}
                          ariaLabel={t("alertRule.variableExpr")}
                          onChange={(value) =>
                            updateVariable(index, { expr: value })
                          }
                        />
                      </FormField>
                    </div>
                  ))}
                </FormField>
                )}
              </>
            ) : null}
            {formStep === 2 ? (
              <>
                {isProbe ? (
                  <FormField
                    label={t("alertRule.probeMetric")}
                    hint={t("alertRule.probeMetricHint")}
                    className="sm:col-span-full"
                    required
                    error={fieldErrors.probeMetric}
                  >
                    <Select
                      value={form.probeMetric}
                      onValueChange={(value) =>
                        setForm({ ...form, probeMetric: value })
                      }
                    >
                      <SelectTrigger aria-label={t("alertRule.probeMetric")}>
                        <SelectValue
                          placeholder={t("alertRule.probeMetric")}
                        />
                      </SelectTrigger>
                      <SelectContent>
                        {formProbeMetrics.map((item) => (
                          <SelectItem key={item} value={item}>
                            {enumLabel(t, item)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                ) : null}
                <FormField
                  label={t("alertRule.levels")}
                  hint={t("alertRule.levelsHint")}
                  className="sm:col-span-full"
                  required
                  error={fieldErrors.levels}
                >
                  <div className="grid gap-3">
                    <p className="text-xs text-muted-foreground">
                      {t("alertRule.levelsHint")}
                    </p>
                    {form.levels.map((level, index) => (
                      <div
                        key={index}
                        className="grid gap-3 rounded-lg border p-3"
                      >
                        <div className="flex items-start gap-2">
                          <div className="min-w-0 flex-1">
                            <FormField
                              label={t("alertRule.levelLabel")}
                              required
                              error={fieldErrors[`level.${index}.levelUid`]}
                            >
                              <Select
                                value={level.levelUid || "NONE"}
                                onValueChange={(value) => {
                                  const next = [...form.levels]
                                  next[index] = {
                                    ...level,
                                    levelUid: value === "NONE" ? "" : value,
                                  }
                                  setForm({ ...form, levels: next })
                                }}
                              >
                                <SelectTrigger
                                  className="w-full"
                                  aria-label={t("alertRule.levelLabel")}
                                >
                                  <SelectValue
                                    placeholder={t(
                                      "alertRule.levelPlaceholder"
                                    )}
                                  />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="NONE">
                                    {t("alertRule.levelPlaceholder")}
                                  </SelectItem>
                                  {levels.map((item) => (
                                    <SelectItem key={item.uid} value={item.uid}>
                                      {item.name}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </FormField>
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="mt-6 shrink-0"
                            aria-label={t("alertRule.removeLevel")}
                            onClick={() =>
                              setForm({
                                ...form,
                                levels: form.levels.filter(
                                  (_, item) => item !== index
                                ),
                              })
                            }
                          >
                            <Trash2 />
                          </Button>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-4">
                          <FormField
                            label={t("alertRule.condition")}
                            required
                            error={fieldErrors[`level.${index}.condition`]}
                          >
                            <Select
                              value={level.condition}
                              onValueChange={(value) => {
                                const next = [...form.levels]
                                next[index] = { ...level, condition: value }
                                setForm({ ...form, levels: next })
                              }}
                            >
                              <SelectTrigger
                                className="w-full"
                                aria-label={t("alertRule.condition")}
                              >
                                <SelectValue
                                  placeholder={t("alertRule.condition")}
                                />
                              </SelectTrigger>
                              <SelectContent>
                                {conditions.map((item) => (
                                  <SelectItem key={item} value={item}>
                                    {enumLabel(t, item)}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </FormField>
                          <FormField
                            label={t("alertRule.threshold")}
                            required
                            error={fieldErrors[`level.${index}.threshold`]}
                          >
                            <Input
                              value={level.threshold}
                              placeholder={t("alertRule.threshold")}
                              onChange={(event) => {
                                const next = [...form.levels]
                                next[index] = {
                                  ...level,
                                  threshold: event.target.value,
                                }
                                setForm({ ...form, levels: next })
                              }}
                            />
                          </FormField>
                          <FormField
                            label={t("alertRule.sample")}
                            required
                            error={fieldErrors[`level.${index}.sample`]}
                          >
                            <Select
                              value={level.sample}
                              onValueChange={(value) => {
                                const next = [...form.levels]
                                next[index] = { ...level, sample: value }
                                setForm({ ...form, levels: next })
                              }}
                            >
                              <SelectTrigger
                                className="w-full"
                                aria-label={t("alertRule.sample")}
                              >
                                <SelectValue
                                  placeholder={t("alertRule.sample")}
                                />
                              </SelectTrigger>
                              <SelectContent>
                                {samples.map((item) => (
                                  <SelectItem key={item} value={item}>
                                    {enumLabel(t, item)}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </FormField>
                          <FormField
                            label={t("alertRule.forSeconds")}
                            required
                            error={fieldErrors[`level.${index}.forSeconds`]}
                          >
                            <div className="flex items-center gap-2">
                              <Input
                                value={String(level.forSeconds)}
                                placeholder={t("alertRule.forSeconds")}
                                onChange={(event) => {
                                  const next = [...form.levels]
                                  next[index] = {
                                    ...level,
                                    forSeconds: Number(
                                      event.target.value || "0"
                                    ),
                                  }
                                  setForm({ ...form, levels: next })
                                }}
                              />
                              <span className="shrink-0 text-sm text-muted-foreground">
                                {t("alertRule.forSecondsUnit")}
                              </span>
                            </div>
                          </FormField>
                        </div>
                      </div>
                    ))}
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        setForm({
                          ...form,
                          levels: [...form.levels, { ...emptyLevel }],
                        })
                      }
                    >
                      {t("alertRule.addLevel")}
                    </Button>
                  </div>
                </FormField>
              </>
            ) : null}
          </StepForm>
        </DialogContent>
      </Dialog>
      <Dialog
        open={movingRule !== null}
        onOpenChange={(value) => {
          if (!value) {
            setMovingRule(null)
            setMoveError("")
            setMoveFieldErrors({})
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("alertRule.moveTitle")}</DialogTitle>
          </DialogHeader>
          <form
            className="flex min-h-0 flex-1 flex-col gap-4"
            onSubmit={onMoveRule}
          >
            <DialogBody className="grid gap-4">
              <FormField
                label={t("alertRule.moveTargetGroup")}
                required
                error={moveFieldErrors.groupUid}
              >
                <Select value={moveGroupUid} onValueChange={setMoveGroupUid}>
                  <SelectTrigger
                    className="w-full"
                    aria-label={t("alertRule.moveTargetGroup")}
                  >
                    <SelectValue
                      placeholder={t("alertRule.moveTargetPlaceholder")}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {groupFlat.map((node) => (
                      <SelectItem
                        key={node.uid}
                        value={node.uid}
                        disabled={node.uid === movingRule?.groupUid}
                      >
                        {`${"— ".repeat(node.depth - 1)}${node.name}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <p className="text-xs text-muted-foreground">
                {t("alertRule.moveHint")}
              </p>
            </DialogBody>
            {moveError ? (
              <p className="text-sm text-destructive">{moveError}</p>
            ) : null}
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setMovingRule(null)}
              >
                {t("action.cancel")}
              </Button>
              <Button
                type="submit"
                disabled={
                  movePending ||
                  !moveGroupUid ||
                  moveGroupUid === movingRule?.groupUid
                }
              >
                {movePending ? t("action.saving") : t("action.move")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <AlertRuleDetailSheet
        detail={detail}
        groups={groups}
        sources={sources}
        probeGroups={probeGroups}
        onOpenChange={(value) => {
          if (!value) {
            setDetail(null)
            if (ruleUid) {
              setParam("ruleUid", "")
            }
          }
        }}
      />
      <DetailSheet
        open={groupDetail !== null}
        title={groupDetail?.name ?? ""}
        description={groupDetail ? <StatusBadge value={groupDetail.status} /> : ""}
        onOpenChange={(value) => {
          if (!value) {
            setGroupDetail(null)
          }
        }}
        fields={
          groupDetail
            ? [
                { label: t("detail.uid"), value: groupDetail.uid },
                {
                  label: t("alertRule.parentGroup"),
                  value: groupDetail.parentUid
                    ? groups.find((item) => item.uid === groupDetail.parentUid)
                        ?.name ?? groupDetail.parentUid
                    : t("alertRule.rootGroup"),
                },
                {
                  label: t("alertRule.labels"),
                  value: <LabelTags labels={groupDetail.labels ?? "{}"} />,
                },
              ]
            : []
        }
      />
      <ConfirmAction
        open={confirm !== null}
        title={
          shownAction === "delete"
            ? t("confirm.deleteTitle")
            : t("confirm.disableTitle")
        }
        description={
          shownAction === "delete"
            ? t("confirm.deleteDescription")
            : t("confirm.disableDescription")
        }
        confirmLabel={t("action.confirm")}
        cancelLabel={t("action.cancel")}
        pending={pending}
        error={confirmError}
        onConfirm={() => void runConfirm()}
        onOpenChange={(value) => {
          if (!value) {
            setConfirm(null)
            setConfirmError("")
          }
        }}
      />
    </section>
  )
}
