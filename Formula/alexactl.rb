# The url, version and sha256 below are placeholders. packaging/homebrew/update-formula.sh rewrites
# them for each release. The repository is private, so the asset is fetched through the GitHub API
# with a token read from HOMEBREW_GITHUB_API_TOKEN or GH_TOKEN (see docs/project/reference/ops/install.md).
require "download_strategy"

class GitHubPrivateReleaseAssetDownloadStrategy < CurlDownloadStrategy
  def _fetch(url:, resolved_url:, timeout:)
    token = ENV["HOMEBREW_GITHUB_API_TOKEN"].presence || ENV["GH_TOKEN"].presence
    if token.nil?
      raise CurlDownloadStrategyError,
            "set HOMEBREW_GITHUB_API_TOKEN to a token that can read the repository"
    end

    curl_download resolved_url,
                  "--header", "Authorization: Bearer #{token}",
                  "--header", "Accept: application/octet-stream",
                  to: temporary_path, timeout: timeout
  end
end

class Alexactl < Formula
  desc "Unofficial command-line control for an Amazon Alexa account"
  homepage "https://github.com/andremmfaria/alexactl"
  url "https://api.github.com/repos/andremmfaria/alexactl/releases/assets/812487123",
      using: GitHubPrivateReleaseAssetDownloadStrategy
  version "0.3.0"
  sha256 "2ec2a9da8c1391e4f4d3e78adf487155e53fb99dec7b89f363d2d045887f4f58"
  license "MIT"

  depends_on "node"

  def install
    system "npm", "install", *std_npm_args
    bin.install_symlink libexec.glob("bin/*")
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/alexactl --version")
    # A key file keeps the test off the keyring. With no session, doctor reports one problem.
    ENV["ALEXACTL_CONFIG_DIR"] = (testpath/"config").to_s
    ENV["ALEXACTL_SESSION_KEY_FILE"] = (testpath/"key").to_s
    system bin/"alexactl", "session", "keygen", "--out", testpath/"key"
    output = shell_output("#{bin}/alexactl doctor 2>&1", 1)
    assert_match "[fail] session present", output
  end
end
