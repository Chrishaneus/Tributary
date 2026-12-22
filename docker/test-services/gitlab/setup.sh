#!/bin/sh
# Runs after GitLab configures itself (GITLAB_POST_RECONFIGURE_SCRIPT): gives root the API token from
# GITLAB_API_TOKEN and makes the root/sandbox project with a README, unless they already exist.
set -e
gitlab-rails runner '
  root = User.find_by_username("root")
  value = ENV.fetch("GITLAB_API_TOKEN")
  unless PersonalAccessToken.find_by_token(value)
    token = root.personal_access_tokens.build(name: "tributary-tests", scopes: [:api], expires_at: 364.days.from_now)
    token.set_token(value)
    token.save!
    puts "Gave root its API token."
  end
  unless Project.find_by_full_path("root/sandbox")
    project = Projects::CreateService.new(
      root, name: "sandbox", path: "sandbox", initialize_with_readme: true, namespace_id: root.namespace.id
    ).execute
    raise project.errors.full_messages.join(", ") unless project.persisted?
    puts "Made root/sandbox."
  end
'
