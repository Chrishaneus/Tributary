<?php
// Makes the test user and gives it the API token from PHORGE_API_TOKEN, unless they already exist.
require_once '/srv/phorge/scripts/init/init-script.php';

$name = getenv('PHORGE_USER') ?: 'tester';
$value = getenv('PHORGE_API_TOKEN');
if (!preg_match('/^api-[a-z0-9]{28}$/', $value)) {
  fwrite(STDERR, "PHORGE_API_TOKEN must be api- followed by 28 lowercase letters or digits.\n");
  exit(1);
}

$user = id(new PhabricatorUser())->loadOneWhere('userName = %s', $name);
if (!$user) {
  $user = id(new PhabricatorUser())->setUsername($name)->setRealName('Test User')->setIsApproved(1);
  $email = id(new PhabricatorUserEmail())->setAddress($name.'@example.invalid')->setIsVerified(1);
  $editor = id(new PhabricatorUserEditor())->setActor($user);
  $editor->createNewUser($user, $email);
  $editor->makeSystemAgentUser($user, false);
  echo "Made the user {$name}.\n";
}

$token = id(new PhabricatorConduitToken())->loadOneWhere('token = %s', $value);
if (!$token) {
  $token = PhabricatorConduitToken::initializeNewToken($user->getPHID(), PhabricatorConduitToken::TYPE_STANDARD);
  $token->setToken($value)->save();
  echo "Gave {$name} its API token.\n";
}

// An empty repository to make revisions in, by its short name or callsign.
$repository = id(new PhabricatorRepository())->loadOneWhere('repositorySlug = %s', 'sandbox');
if (!$repository) {
  PhabricatorRepository::initializeNewRepository($user)
    ->setVersionControlSystem(PhabricatorRepositoryType::REPOSITORY_TYPE_GIT)
    ->setName('sandbox')
    ->setRepositorySlug('sandbox')
    ->setCallsign('SANDBOX')
    ->save();
  echo "Made the repository sandbox.\n";
}
