package service

import (
	"context"

	v1 "github.com/aide-family/moon/api/alioth/v1"
	"github.com/aide-family/moon/app/alioth/internal/biz/alertrule"
	"github.com/aide-family/moon/app/alioth/pkg/bo"
)

type AlertRuleService struct {
	v1.UnimplementedAlertRuleServiceServer
	rulebook *alertrule.Rulebook
}

func NewAlertRuleService(rulebook *alertrule.Rulebook) *AlertRuleService {
	return &AlertRuleService{rulebook: rulebook}
}

func (s *AlertRuleService) CreateAlertRuleGroup(ctx context.Context, req *v1.CreateAlertRuleGroupRequest) (*v1.CreateAlertRuleGroupResponse, error) {
	item, err := s.rulebook.CreateGroup(ctx, req.GetName(), req.GetParentUid(), req.GetLabels())
	if err != nil {
		return nil, err
	}
	return &v1.CreateAlertRuleGroupResponse{Group: groupItem(*item)}, nil
}

func (s *AlertRuleService) UpdateAlertRuleGroup(ctx context.Context, req *v1.UpdateAlertRuleGroupRequest) (*v1.UpdateAlertRuleGroupResponse, error) {
	item, err := s.rulebook.UpdateGroup(ctx, req.GetUid(), req.GetName(), req.GetParentUid(), req.GetLabels())
	if err != nil {
		return nil, err
	}
	return &v1.UpdateAlertRuleGroupResponse{Group: groupItem(*item)}, nil
}

func (s *AlertRuleService) UpdateAlertRuleGroupStatus(ctx context.Context, req *v1.UpdateAlertRuleGroupStatusRequest) (*v1.UpdateAlertRuleGroupStatusResponse, error) {
	item, err := s.rulebook.UpdateGroupStatus(ctx, req.GetUid(), req.GetStatus())
	if err != nil {
		return nil, err
	}
	return &v1.UpdateAlertRuleGroupStatusResponse{Group: groupItem(*item)}, nil
}

func (s *AlertRuleService) DeleteAlertRuleGroup(ctx context.Context, req *v1.DeleteAlertRuleGroupRequest) (*v1.DeleteAlertRuleGroupResponse, error) {
	if err := s.rulebook.DeleteGroup(ctx, req.GetUid()); err != nil {
		return nil, err
	}
	return &v1.DeleteAlertRuleGroupResponse{}, nil
}

func (s *AlertRuleService) ListAlertRuleGroups(ctx context.Context, req *v1.ListAlertRuleGroupsRequest) (*v1.ListAlertRuleGroupsResponse, error) {
	items, total, page, pageSize, err := s.rulebook.ListGroups(ctx, req.GetPage(), req.GetPageSize(), req.GetName(), req.GetAll())
	if err != nil {
		return nil, err
	}
	return &v1.ListAlertRuleGroupsResponse{Items: groupItems(items), Total: int32(total), Page: int32(page), PageSize: int32(pageSize)}, nil
}

func (s *AlertRuleService) ListLabelOptions(ctx context.Context, req *v1.ListLabelOptionsRequest) (*v1.ListLabelOptionsResponse, error) {
	items, err := s.rulebook.LabelOptions(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]*v1.LabelOptionItem, 0, len(items))
	for _, item := range items {
		out = append(out, &v1.LabelOptionItem{Key: item.Key, Values: item.Values})
	}
	return &v1.ListLabelOptionsResponse{Items: out}, nil
}

func (s *AlertRuleService) CreateAlertRule(ctx context.Context, req *v1.CreateAlertRuleRequest) (*v1.CreateAlertRuleResponse, error) {
	item, err := s.rulebook.CreateRule(ctx, ruleInput("", req))
	if err != nil {
		return nil, err
	}
	return &v1.CreateAlertRuleResponse{Rule: ruleItem(*item)}, nil
}

func (s *AlertRuleService) UpdateAlertRule(ctx context.Context, req *v1.UpdateAlertRuleRequest) (*v1.UpdateAlertRuleResponse, error) {
	in := bo.AlertRule{
		UID: req.GetUid(), GroupUID: req.GetGroupUid(), Name: req.GetName(), Driver: req.GetDriver(),
		Expr: req.GetExpr(), Labels: req.GetLabels(), DatasourceLabels: req.GetDatasourceLabels(),
		Summary: req.GetSummary(), Description: req.GetDescription(), Levels: levelInputs(req.GetLevels()),
		Variables:        variableInputs(req.GetVariables()),
		ProbeGroupLabels: req.GetProbeGroupLabels(), ProbeIntervalSeconds: int(req.GetProbeIntervalSeconds()),
		ProbeMetric: req.GetProbeMetric(),
	}
	item, err := s.rulebook.UpdateRule(ctx, in)
	if err != nil {
		return nil, err
	}
	return &v1.UpdateAlertRuleResponse{Rule: ruleItem(*item)}, nil
}

func (s *AlertRuleService) MoveAlertRule(ctx context.Context, req *v1.MoveAlertRuleRequest) (*v1.MoveAlertRuleResponse, error) {
	item, err := s.rulebook.MoveRule(ctx, req.GetUid(), req.GetGroupUid())
	if err != nil {
		return nil, err
	}
	return &v1.MoveAlertRuleResponse{Rule: ruleItem(*item)}, nil
}

func (s *AlertRuleService) UpdateAlertRuleStatus(ctx context.Context, req *v1.UpdateAlertRuleStatusRequest) (*v1.UpdateAlertRuleStatusResponse, error) {
	item, err := s.rulebook.UpdateRuleStatus(ctx, req.GetUid(), req.GetStatus())
	if err != nil {
		return nil, err
	}
	return &v1.UpdateAlertRuleStatusResponse{Rule: ruleItem(*item)}, nil
}

func (s *AlertRuleService) DeleteAlertRule(ctx context.Context, req *v1.DeleteAlertRuleRequest) (*v1.DeleteAlertRuleResponse, error) {
	if err := s.rulebook.DeleteRule(ctx, req.GetUid()); err != nil {
		return nil, err
	}
	return &v1.DeleteAlertRuleResponse{}, nil
}

func (s *AlertRuleService) GetAlertRule(ctx context.Context, req *v1.GetAlertRuleRequest) (*v1.GetAlertRuleResponse, error) {
	item, err := s.rulebook.GetRule(ctx, req.GetUid())
	if err != nil {
		return nil, err
	}
	return &v1.GetAlertRuleResponse{Rule: ruleItem(*item)}, nil
}

func (s *AlertRuleService) ListAlertRules(ctx context.Context, req *v1.ListAlertRulesRequest) (*v1.ListAlertRulesResponse, error) {
	items, total, page, pageSize, err := s.rulebook.ListRules(ctx, req.GetPage(), req.GetPageSize(), req.GetGroupUid(), req.GetName(), req.GetIncludeDescendants())
	if err != nil {
		return nil, err
	}
	return &v1.ListAlertRulesResponse{Items: ruleItems(items), Total: int32(total), Page: int32(page), PageSize: int32(pageSize)}, nil
}

func ruleInput(uid string, req *v1.CreateAlertRuleRequest) bo.AlertRule {
	return bo.AlertRule{
		UID: uid, GroupUID: req.GetGroupUid(), Name: req.GetName(), Driver: req.GetDriver(),
		Expr: req.GetExpr(), Labels: req.GetLabels(), DatasourceLabels: req.GetDatasourceLabels(),
		Summary: req.GetSummary(), Description: req.GetDescription(), Levels: levelInputs(req.GetLevels()),
		Variables:        variableInputs(req.GetVariables()),
		ProbeGroupLabels: req.GetProbeGroupLabels(), ProbeIntervalSeconds: int(req.GetProbeIntervalSeconds()),
		ProbeMetric: req.GetProbeMetric(),
	}
}
