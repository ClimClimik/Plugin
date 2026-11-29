<?php
// Builds wAuth.phar: php -d phar.readonly=0 build.php
$out = __DIR__ . "/wAuth.phar";
@unlink($out);
$phar = new Phar($out);
$phar->startBuffering();
foreach(["plugin.yml"] as $f) $phar->addFile(__DIR__ . "/$f", $f);
$it = new RecursiveIteratorIterator(new RecursiveDirectoryIterator(__DIR__, FilesystemIterator::SKIP_DOTS));
foreach($it as $file){
    $rel = str_replace("\\", "/", substr($file->getPathname(), strlen(__DIR__) + 1));
    if(str_starts_with($rel, "src/") || str_starts_with($rel, "resources/")) $phar->addFile($file->getPathname(), $rel);
}
$phar->setStub('<?php __HALT_COMPILER();');
$phar->stopBuffering();
echo "Built $out (" . count($phar) . " files)\n";
