<?php

/**
 * Собирает плагины в .phar для PocketMine-MP.
 * Запуск: php -d phar.readonly=0 build.php
 */

declare(strict_types=1);

$root = __DIR__;
$dist = $root . "/dist";
@mkdir($dist);

foreach(glob($root . "/PS*/plugin.yml") as $manifest){
	$dir = dirname($manifest);
	preg_match('/^name:\s*(\S+)/m', file_get_contents($manifest), $n);
	preg_match('/^version:\s*(\S+)/m', file_get_contents($manifest), $v);
	$file = sprintf("%s/%s_v%s.phar", $dist, $n[1], $v[1]);
	@unlink($file);

	$phar = new Phar($file);
	$phar->startBuffering();
	$phar->setSignatureAlgorithm(Phar::SHA1);
	$phar->buildFromDirectory($dir, '/\.(php|yml)$/');
	$phar->setStub("<?php __HALT_COMPILER();");
	$phar->stopBuffering();
	printf("%-28s %6.1f KB\n", basename($file), filesize($file) / 1024);
}
