package main

import (
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/aide-family/moon/app/alioth/internal/conf"
	"github.com/aide-family/moon/pkg/bootstrap"
)

func TestLoadConfig(t *testing.T) {
	// 不能直接读仓库里的 config.yaml：bootstrap 会自动加载最近的上层 .env，
	// 而根目录 Makefile 又会把 .env 导出成进程环境变量，开发者本机的配置会
	// 覆盖内置默认值。复制到临时目录、放一个空 .env 停住 dotenv 查找，并临时
	// 清掉这些变量，测试才只验证 config.yaml 的默认值。
	unsetEnv(t,
		"ALIOTH_HTTP_ADDR",
		"ALIOTH_GRPC_ADDR",
		"ALIOTH_REDIS_ADDR",
		"ALIOTH_DEPLOY_ALKAID_PACKAGE_PATH",
		"ALIOTH_DEPLOY_ALKAID_DOWNLOAD_URL",
	)
	body, err := os.ReadFile("../../configs/config.yaml")
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, ".env"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	configPath := filepath.Join(dir, "config.yaml")
	if err := os.WriteFile(configPath, body, 0o600); err != nil {
		t.Fatal(err)
	}
	bc, err := bootstrap.Load[conf.Bootstrap](configPath, slog.Default())
	if err != nil {
		t.Fatal(err)
	}
	if bc.GetServer().GetHttp().GetAddr() != "0.0.0.0:8000" {
		t.Fatalf("http addr = %q", bc.GetServer().GetHttp().GetAddr())
	}
	if bc.GetServer().GetGrpc().GetAddr() != "0.0.0.0:9000" {
		t.Fatalf("grpc addr = %q", bc.GetServer().GetGrpc().GetAddr())
	}
	if bc.GetData().GetDatabase().GetSource() == "" {
		t.Fatal("database source is empty")
	}
	if bc.GetData().GetRedis().GetAddr() != "127.0.0.1:6379" {
		t.Fatalf("redis addr = %q", bc.GetData().GetRedis().GetAddr())
	}
	// 内置安装包路径的占位符不能带花括号，否则会被 ${VAR:default} 展开提前截断。
	if got := bc.GetDeploy().GetAlkaidPackagePath(); got != "/app/alkaid/alkaid_<version>_linux_<arch>.tar.gz" {
		t.Fatalf("alkaid package path = %q", got)
	}
	if got := bc.GetDeploy().GetAlkaidDownloadUrl(); !strings.Contains(got, "/alkaid_<version>_linux_<arch>.tar.gz") {
		t.Fatalf("alkaid download url = %q", got)
	}
}

// unsetEnv 在测试期间移除变量，结束后恢复；用于隔离外层 Makefile 导出的 .env。
func unsetEnv(t *testing.T, keys ...string) {
	t.Helper()
	for _, key := range keys {
		value, existed := os.LookupEnv(key)
		if err := os.Unsetenv(key); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			if existed {
				_ = os.Setenv(key, value)
				return
			}
			_ = os.Unsetenv(key)
		})
	}
}
